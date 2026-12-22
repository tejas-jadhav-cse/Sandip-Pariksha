/**
 * Whether this browser draws WebGL2 on a real graphics card (D-164).
 *
 * The React Bits backgrounds are skipped without it: with no WebGL2, or with
 * WebGL drawn in software (SwiftShader, llvmpipe, Microsoft Basic Render
 * Driver — a lab PC without a graphics driver, or headless Chrome), the
 * shaders run on the CPU and starve the page.
 */
const SOFTWARE_RENDERER = /swiftshader|llvmpipe|softpipe|basic render|software/i;

export function hasHardwareWebGL2(): boolean {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2', {failIfMajorPerformanceCaveat: true});
    if (!gl) return false;
    const info = gl.getExtension('WEBGL_debug_renderer_info');
    const renderer = String(
      gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER) ?? '',
    );
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return !SOFTWARE_RENDERER.test(renderer);
  } catch {
    return false;
  }
}
