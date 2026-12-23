"use client";

import { useSyncExternalStore } from "react";
import { CREATOR } from "@/lib/creator";

const subscribe = () => () => {};
const getYear = () => new Date().getFullYear();
const getServerYear = () => null;

export default function Footer() {
  const year = useSyncExternalStore(subscribe, getYear, getServerYear);

  return (
    <footer className="creator-footer">
      <p>
        © {year ?? ""}{" "}
        <a href={CREATOR.site} target="_blank" rel="noopener noreferrer">{CREATOR.name}</a>.
        {" "}All rights reserved.
      </p>
    </footer>
  );
}
