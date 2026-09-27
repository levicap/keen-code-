// Package objstore stores exports (and other large files) in S3-compatible
// object storage, or in a local directory when no S3 service is configured.
package objstore

import (
	"context"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"net/url"
	"os"
	"path/filepath"
	"strings"

	"github.com/minio/minio-go/v7"
	"github.com/minio/minio-go/v7/pkg/credentials"
)

// ErrNotFound is returned by Get for missing objects.
var ErrNotFound = errors.New("object not found")

type Store interface {
	Put(ctx context.Context, key string, r io.Reader, size int64, contentType string) error
	Get(ctx context.Context, key string) (io.ReadCloser, int64, error)
	// DeletePrefix removes every object whose key starts with prefix.
	DeletePrefix(ctx context.Context, prefix string) error
}

// Open parses a store URL:
//
//	s3://ACCESS_KEY:SECRET_KEY@host[:port]/bucket[?region=…&insecure=true]
//	file:///absolute/directory
func Open(ctx context.Context, raw string) (Store, error) {
	u, err := url.Parse(raw)
	if err != nil {
		return nil, fmt.Errorf("object store URL: %w", err)
	}
	switch u.Scheme {
	case "file":
		dir := u.Path
		if u.Host != "" { // file://C:/dir on Windows
			dir = u.Host + u.Path
		}
		if len(dir) > 2 && dir[0] == '/' && dir[2] == ':' {
			dir = dir[1:]
		}
		return NewDir(filepath.FromSlash(dir))
	case "s3":
		bucket := strings.Trim(u.Path, "/")
		if bucket == "" || u.User == nil {
			return nil, errors.New("object store URL: s3://ACCESS_KEY:SECRET_KEY@host/bucket")
		}
		secret, _ := u.User.Password()
		c, err := minio.New(u.Host, &minio.Options{
			Creds:  credentials.NewStaticV4(u.User.Username(), secret, ""),
			Secure: u.Query().Get("insecure") != "true",
			Region: u.Query().Get("region"),
		})
		if err != nil {
			return nil, err
		}
		s := &S3{client: c, bucket: bucket}
		if u.Query().Get("create") == "true" {
			if ok, err := c.BucketExists(ctx, bucket); err != nil {
				return nil, fmt.Errorf("object store: %w", err)
			} else if !ok {
				if err := c.MakeBucket(ctx, bucket, minio.MakeBucketOptions{Region: u.Query().Get("region")}); err != nil {
					return nil, fmt.Errorf("object store: create bucket: %w", err)
				}
			}
		}
		return s, nil
	}
	return nil, fmt.Errorf("object store URL: unsupported scheme %q (use s3:// or file://)", u.Scheme)
}

// S3 stores objects in one bucket of an S3-compatible service.
type S3 struct {
	client *minio.Client
	bucket string
}

func (s *S3) Put(ctx context.Context, key string, r io.Reader, size int64, contentType string) error {
	_, err := s.client.PutObject(ctx, s.bucket, key, r, size, minio.PutObjectOptions{ContentType: contentType})
	return err
}

func (s *S3) Get(ctx context.Context, key string) (io.ReadCloser, int64, error) {
	obj, err := s.client.GetObject(ctx, s.bucket, key, minio.GetObjectOptions{})
	if err != nil {
		return nil, 0, err
	}
	st, err := obj.Stat()
	if err != nil {
		obj.Close()
		if minio.ToErrorResponse(err).Code == "NoSuchKey" {
			return nil, 0, ErrNotFound
		}
		return nil, 0, err
	}
	return obj, st.Size, nil
}

func (s *S3) DeletePrefix(ctx context.Context, prefix string) error {
	if prefix == "" {
		return errors.New("refusing to delete an empty prefix")
	}
	objects := s.client.ListObjects(ctx, s.bucket, minio.ListObjectsOptions{Prefix: prefix, Recursive: true})
	for e := range s.client.RemoveObjects(ctx, s.bucket, objects, minio.RemoveObjectsOptions{}) {
		if e.Err != nil {
			return e.Err
		}
	}
	// Surface listing errors, which RemoveObjects swallows.
	for o := range s.client.ListObjects(ctx, s.bucket, minio.ListObjectsOptions{Prefix: prefix, Recursive: true, MaxKeys: 1}) {
		if o.Err != nil {
			return o.Err
		}
		return fmt.Errorf("objects remain under %q after deletion", prefix)
	}
	return nil
}

// Dir stores objects as files under a directory.
type Dir struct{ root string }

func NewDir(root string) (*Dir, error) {
	if err := os.MkdirAll(root, 0o700); err != nil {
		return nil, err
	}
	return &Dir{root: root}, nil
}

func (d *Dir) path(key string) (string, error) {
	clean := filepath.Clean(filepath.FromSlash(key))
	if key == "" || filepath.IsAbs(clean) || clean == "." || strings.HasPrefix(clean, "..") {
		return "", fmt.Errorf("invalid object key %q", key)
	}
	return filepath.Join(d.root, clean), nil
}

func (d *Dir) Put(_ context.Context, key string, r io.Reader, _ int64, _ string) error {
	p, err := d.path(key)
	if err != nil {
		return err
	}
	if err := os.MkdirAll(filepath.Dir(p), 0o700); err != nil {
		return err
	}
	tmp, err := os.CreateTemp(filepath.Dir(p), ".upload-*")
	if err != nil {
		return err
	}
	defer os.Remove(tmp.Name())
	if _, err := io.Copy(tmp, r); err != nil {
		tmp.Close()
		return err
	}
	if err := tmp.Close(); err != nil {
		return err
	}
	return os.Rename(tmp.Name(), p)
}

func (d *Dir) Get(_ context.Context, key string) (io.ReadCloser, int64, error) {
	p, err := d.path(key)
	if err != nil {
		return nil, 0, err
	}
	f, err := os.Open(p)
	if errors.Is(err, fs.ErrNotExist) {
		return nil, 0, ErrNotFound
	}
	if err != nil {
		return nil, 0, err
	}
	st, err := f.Stat()
	if err != nil {
		f.Close()
		return nil, 0, err
	}
	return f, st.Size(), nil
}

func (d *Dir) DeletePrefix(_ context.Context, prefix string) error {
	if prefix == "" {
		return errors.New("refusing to delete an empty prefix")
	}
	// Keys are slash-separated; a prefix ending in "/" names a directory.
	if strings.HasSuffix(prefix, "/") {
		p, err := d.path(strings.TrimSuffix(prefix, "/"))
		if err != nil {
			return err
		}
		return os.RemoveAll(p)
	}
	return filepath.WalkDir(d.root, func(path string, e fs.DirEntry, err error) error {
		if err != nil || e.IsDir() {
			return err
		}
		rel, _ := filepath.Rel(d.root, path)
		if strings.HasPrefix(filepath.ToSlash(rel), prefix) {
			return os.Remove(path)
		}
		return nil
	})
}
