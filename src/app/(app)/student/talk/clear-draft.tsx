"use client";
import { useEffect } from "react";

/** Shown once a request is sent: the saved draft isn't needed any more. */
export function ClearDraft() {
  useEffect(() => { sessionStorage.removeItem("mera-safar:talk-draft"); }, []);
  return null;
}
