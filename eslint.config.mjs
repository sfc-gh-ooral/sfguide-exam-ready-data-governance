import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const config = [
  ...nextVitals, ...nextTs,
  { ignores: [".next/**", "out/**", "docs/try/**", "next-env.d.ts"] },
  // React Compiler advisory rule. The app doesn't use the compiler; the flagged effects read the URL,
  // localStorage or mount state once on the client, which the static export requires.
  { rules: { "react-hooks/set-state-in-effect": "off" } },
];
export default config;
