/** @param {unknown} value @param {string} field */
function optionalBinding(value, field) {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== 'string' || !/^[A-Za-z_][A-Za-z0-9_]*$/.test(value)) {
    throw Error(`.openai/hosting.json 的 ${field} 须为有效的绑定名称，或省略该字段`);
  }
  return value;
}

/** @param {Record<string, unknown>} config */
export function readHostingBindings(config) {
  return { d1: optionalBinding(config.d1, 'd1'), r2: optionalBinding(config.r2, 'r2') };
}
