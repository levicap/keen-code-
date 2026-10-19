"use client";
import { track } from "keen-analytics";
export default function TestControls() { return <button onClick={() => track("sdk_test_signup",{plan:"test"})}>Send test signup event</button>; }
