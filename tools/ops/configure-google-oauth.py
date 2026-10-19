"""Copy only Google's OAuth pair to Keen's VPS; never print either credential.

Requires paramiko in the operator's runtime (not a project dependency).
SSH host keys must already be in known_hosts. Passwords are prompted, not saved.
The default is read-only; --apply makes a mode-0600 backup and atomic update.
"""
import argparse
import datetime
import getpass
import pathlib
import re
import stat

import paramiko


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--host", required=True)
    parser.add_argument("--user", default="root")
    parser.add_argument("--local-env", default=".env")
    parser.add_argument("--remote-env", required=True)
    parser.add_argument("--apply", action="store_true")
    args = parser.parse_args()
    keys = ("KEEN_GOOGLE_CLIENT_ID", "KEEN_GOOGLE_CLIENT_SECRET")
    values = {}
    for line in pathlib.Path(args.local_env).read_text(encoding="utf-8-sig").splitlines():
        key, sep, value = line.partition("=")
        if sep and key in keys:
            values[key] = value.strip().strip("\"'")
    if any(not values.get(key) or not re.fullmatch(r"[A-Za-z0-9_.-]+", values[key]) for key in keys):
        raise SystemExit("Both valid Google values must exist in the local ignored env file")
    client = paramiko.SSHClient()
    client.load_host_keys(str(pathlib.Path.home() / ".ssh" / "known_hosts"))
    # RejectPolicy is intentional: never trust a new/changed host automatically.
    client.connect(args.host, username=args.user, password=getpass.getpass("VPS password: "),
                   look_for_keys=False, allow_agent=False, timeout=15)
    try:
        with client.open_sftp() as sftp:
            if not stat.S_ISREG(sftp.lstat(args.remote_env).st_mode):
                raise SystemExit("Remote env must be a regular file")
            with sftp.open(args.remote_env, "rb") as stream:
                original = stream.read()
            lines = original.decode("utf-8").splitlines()
            existing = dict(line.split("=", 1) for line in lines if "=" in line and not line.startswith("#"))
            print("Local Google pair: present; remote pair matches:", all(existing.get(k, "").strip("\"'") == values[k] for k in keys))
            if not args.apply:
                print("Read-only check complete; no configuration changed")
                return
            stamp = datetime.datetime.now(datetime.timezone.utc).strftime("%Y%m%dT%H%M%SZ")
            backup = args.remote_env + ".before-google-" + stamp
            with sftp.open(backup, "wx") as stream:
                stream.chmod(0o600)
                stream.write(original)
            updated = [line for line in lines if line.partition("=")[0] not in keys]
            updated.extend(key + "=" + values[key] for key in keys)
            temporary = args.remote_env + ".google-" + stamp
            with sftp.open(temporary, "wx") as stream:
                stream.chmod(0o600)
                stream.write(("\n".join(updated) + "\n").encode())
            sftp.posix_rename(temporary, args.remote_env)
            print("Updated only the Google pair; protected backup:", backup)
            print("Services have not been restarted by this tool")
    finally:
        client.close()


if __name__ == "__main__":
    main()
