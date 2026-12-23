import next from "eslint-config-next/core-web-vitals";
import ts from "eslint-config-next/typescript";

const config = [
  { ignores: [".next/**", "public/**", "next-env.d.ts", "node_modules/**"] },
  ...next,
  ...ts,
];
export default config;
