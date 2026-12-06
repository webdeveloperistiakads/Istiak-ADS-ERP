import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    // docs/process/rules.md "UI rule: dropdowns": one Select, one DatePicker.
    files: ["src/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-syntax": [
        "error",
        {
          selector: "JSXOpeningElement[name.name='select']",
          message:
            "Use <Select> from @/components/surface/select — native <select> is not allowed (docs/process/rules.md)",
        },
        {
          selector: "JSXAttribute[name.name='type'][value.value=/^(date|time|datetime-local|month|week)$/]",
          message:
            "Use <DatePicker> from @/components/surface/date-picker — native date/time inputs are not allowed (docs/process/rules.md)",
        },
      ],
      "no-alert": "error",
    },
  },
  {
    // B16-5 removes them
    files: [
      "src/components/iris/**/*.{ts,tsx}",
      "src/lib/iris/**/*.{ts,tsx}",
      "src/features/assistant/**/*.{ts,tsx}",
      "src/app/**/iris/**/*.{ts,tsx}",
      "src/app/**/istiak-ai/**/*.{ts,tsx}",
    ],
    rules: {
      "no-alert": "off",
    },
  },
  globalIgnores([".next/**", ".next-*/**", "out/**", "build/**", "next-env.d.ts"]),
]);

export default eslintConfig;
