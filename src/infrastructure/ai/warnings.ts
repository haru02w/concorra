/**
 * The local qwen base model stalls on grammar-constrained JSON, so the
 * provider is created with `supportsStructuredOutputs: false` and every chat
 * call emits the same "responseFormat is not supported" warning. The fallback
 * (`json_object` + Zod validation) works — suppress only that noise and keep
 * every other AI SDK warning visible.
 */
export function installAiWarningFilter(): void {
  if (globalThis.AI_SDK_LOG_WARNINGS) return;

  globalThis.AI_SDK_LOG_WARNINGS = ({ warnings, provider, model }) => {
    const visible = warnings.filter((w) => !(w.type === "unsupported" && w.feature === "responseFormat"));
    if (!visible.length) return;
    const prefix = `AI SDK Warning${provider && model ? ` (${provider} / ${model})` : ""}:`;
    for (const warning of visible) {
      switch (warning.type) {
        case "unsupported":
          console.warn(`${prefix} The feature "${warning.feature}" is not supported.${warning.details ? ` ${warning.details}` : ""}`);
          break;
        case "compatibility":
          console.warn(`${prefix} The feature "${warning.feature}" is used in a compatibility mode.${warning.details ? ` ${warning.details}` : ""}`);
          break;
        case "deprecated":
          console.warn(`${prefix} Deprecated: "${warning.setting}". ${warning.message}`);
          break;
        default:
          console.warn(`${prefix} ${JSON.stringify(warning)}`);
      }
    }
  };
}
