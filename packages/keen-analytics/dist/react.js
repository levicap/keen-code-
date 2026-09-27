import {
  ignoreThisBrowser,
  init,
  ref,
  track
} from "./core-IXFYBAHE.js";

// src/react.js
import { useEffect } from "react";
function KeenAnalytics(props) {
  var site = props.site, host = props.host;
  useEffect(
    function() {
      init(props);
    },
    [site, host]
  );
  return null;
}
export {
  KeenAnalytics,
  ignoreThisBrowser,
  init,
  ref,
  track
};
