"use client";

import { useEffect, useRef, useState } from "react";

// useNearView turns true (once) when the element comes within margin of the
// viewport. Heavy below-the-fold widgets use it to load and render only when
// someone is about to see them, keeping the first load light.
export function useNearView<T extends Element>(margin = "400px") {
  const ref = useRef<T>(null);
  const [near, setNear] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || near) return;
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setNear(true);
          io.disconnect();
        }
      },
      { rootMargin: `${margin} 0px` },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [near, margin]);
  return [ref, near] as const;
}
