import { useEffect } from "react";
import { init } from "./index.js";

export { init, track, ref, ignoreThisBrowser } from "./index.js";

// <KeenAnalytics site="…" host="https://c.example.com" /> — render once, near the root.
export function KeenAnalytics(props) {
  var site = props.site,
    host = props.host;
  useEffect(
    function () {
      init(props);
    },
    [site, host],
  );
  return null;
}
