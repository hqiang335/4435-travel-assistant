// ModelScope serves the workspace inside its full-screen sharing page.
export function isModelScopeApp(url) {
  return url.protocol === 'https:' && url.hostname.endsWith('.ms.show');
}

export const studioFramePolicy = "frame-ancestors 'self' https://modelscope.cn https://www.modelscope.cn";
