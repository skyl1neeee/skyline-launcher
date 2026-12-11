import { useEffect, useRef } from "react";

interface FluidBackgroundProps {
  enabled: boolean;
  accentHex: string;
  accentSecondaryHex?: string;
  reducedMotion?: boolean;
  suspended?: boolean;
}

interface RgbColor {
  r: number;
  g: number;
  b: number;
}

interface TexFormat {
  internalFormat: number;
  format: number;
}

interface FBO {
  texture: WebGLTexture;
  fbo: WebGLFramebuffer;
  width: number;
  height: number;
  texelSizeX: number;
  texelSizeY: number;
  attach: (id: number) => number;
}

interface DoubleFBO {
  width: number;
  height: number;
  texelSizeX: number;
  texelSizeY: number;
  read: FBO;
  write: FBO;
  swap: () => void;
}

function parseHexToUnitRgb(hex: string): [number, number, number] {
  const clean = hex.replace("#", "").trim();
  const full =
    clean.length === 3
      ? clean
          .split("")
          .map((c) => c + c)
          .join("")
      : clean;
  const num = parseInt(full, 16);
  if (Number.isNaN(num)) return [124 / 255, 156 / 255, 255 / 255];
  return [((num >> 16) & 255) / 255, ((num >> 8) & 255) / 255, (num & 255) / 255];
}

function parseCssRgbTuple(raw: string): [number, number, number] | null {
  const parts = raw
    .split(",")
    .map((s) => Number(s.trim()))
    .filter((n) => Number.isFinite(n));
  if (parts.length !== 3) return null;
  return [parts[0] / 255, parts[1] / 255, parts[2] / 255];
}

function buildThemePalette(
  accentHex: string,
  accentSecondaryHex?: string
): RgbColor[] {
  const styles =
    typeof document !== "undefined"
      ? getComputedStyle(document.documentElement)
      : null;
  const cssAccent = styles
    ? parseCssRgbTuple(styles.getPropertyValue("--accent-rgb"))
    : null;
  const cssAccent2 = styles
    ? parseCssRgbTuple(styles.getPropertyValue("--accent2-rgb"))
    : null;

  const [r1, g1, b1] = cssAccent ?? parseHexToUnitRgb(accentHex);
  const [r2, g2, b2] =
    cssAccent2 ?? parseHexToUnitRgb(accentSecondaryHex || accentHex);

  // Subtle, noble smoke intensity so glass cards and text remain crisp
  const scalePrimary = 0.23;
  const scaleSecondary = 0.19;
  const scaleMist = 0.16;

  return [
    { r: r1 * scalePrimary, g: g1 * scalePrimary, b: b1 * scalePrimary },
    { r: r2 * scaleSecondary, g: g2 * scaleSecondary, b: b2 * scaleSecondary },
    {
      r: (r1 * 0.65 + 0.35 * 0.82) * scaleMist,
      g: (g1 * 0.65 + 0.35 * 0.88) * scaleMist,
      b: (b1 * 0.65 + 0.35 * 1.0) * scaleMist,
    },
  ];
}

export function FluidBackground({
  enabled,
  accentHex,
  accentSecondaryHex,
  reducedMotion = false,
  suspended = false,
}: FluidBackgroundProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const paletteRef = useRef<RgbColor[]>(
    buildThemePalette(accentHex, accentSecondaryHex)
  );
  const paletteIdxRef = useRef(0);

  useEffect(() => {
    paletteRef.current = buildThemePalette(accentHex, accentSecondaryHex);
  }, [accentHex, accentSecondaryHex]);

  useEffect(() => {
    if (!enabled || suspended) return;
    const canvas = canvasRef.current;
    if (!canvas) return;

    const params: WebGLContextAttributes = {
      alpha: true,
      depth: false,
      stencil: false,
      antialias: false,
      preserveDrawingBuffer: false,
      powerPreference: "low-power",
    };

    const gl2 = canvas.getContext("webgl2", params) as WebGL2RenderingContext | null;
    const gl1 = !gl2
      ? ((canvas.getContext("webgl", params) ||
          canvas.getContext("experimental-webgl", params)) as WebGLRenderingContext | null)
      : null;
    const gl: WebGL2RenderingContext | WebGLRenderingContext | null = gl2 || gl1;
    if (!gl) return;

    let halfFloatTexType: number;
    let supportLinearFiltering = false;

    if (gl2) {
      gl2.getExtension("EXT_color_buffer_float");
      supportLinearFiltering = Boolean(
        gl2.getExtension("OES_texture_float_linear")
      );
      halfFloatTexType = gl2.HALF_FLOAT;
    } else {
      const halfFloat = gl.getExtension("OES_texture_half_float");
      if (!halfFloat) return;
      supportLinearFiltering = Boolean(
        gl.getExtension("OES_texture_half_float_linear")
      );
      halfFloatTexType = halfFloat.HALF_FLOAT_OES;
    }

    const supportFormat = (
      internalFormat: number,
      format: number,
      type: number
    ): TexFormat | null => {
      const tex = gl.createTexture();
      const fbo = gl.createFramebuffer();
      if (!tex || !fbo) return null;
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texImage2D(
        gl.TEXTURE_2D,
        0,
        internalFormat,
        4,
        4,
        0,
        format,
        type,
        null
      );
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.framebufferTexture2D(
        gl.FRAMEBUFFER,
        gl.COLOR_ATTACHMENT0,
        gl.TEXTURE_2D,
        tex,
        0
      );
      const ok =
        gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.deleteFramebuffer(fbo);
      gl.deleteTexture(tex);
      return ok ? { internalFormat, format } : null;
    };

    const formatRGBA = gl2
      ? supportFormat(gl2.RGBA16F, gl2.RGBA, halfFloatTexType) ??
        supportFormat(gl2.RGBA, gl2.RGBA, gl2.UNSIGNED_BYTE)
      : supportFormat(gl.RGBA, gl.RGBA, halfFloatTexType) ??
        supportFormat(gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE);
    const formatRG = gl2
      ? supportFormat(gl2.RG16F, gl2.RG, halfFloatTexType) ?? formatRGBA
      : formatRGBA;
    const formatR = gl2
      ? supportFormat(gl2.R16F, gl2.RED, halfFloatTexType) ?? formatRGBA
      : formatRGBA;

    if (!formatRGBA || !formatRG || !formatR) return;

    const texType =
      gl2 && formatRGBA.internalFormat === gl2.RGBA
        ? gl.UNSIGNED_BYTE
        : halfFloatTexType;

    const createdShaders: WebGLShader[] = [];
    const createdPrograms: WebGLProgram[] = [];
    const createdTextures: WebGLTexture[] = [];
    const createdFbos: WebGLFramebuffer[] = [];

    const compileShader = (
      type: number,
      source: string,
      keywords?: string[]
    ): WebGLShader => {
      const prefix = keywords
        ? keywords.map((k) => `#define ${k}\n`).join("")
        : "";
      const shader = gl.createShader(type)!;
      gl.shaderSource(shader, prefix + source);
      gl.compileShader(shader);
      createdShaders.push(shader);
      return shader;
    };

    const createProgram = (
      vs: WebGLShader,
      fs: WebGLShader
    ): {
      program: WebGLProgram;
      uniforms: Record<string, WebGLUniformLocation | null>;
    } => {
      const program = gl.createProgram()!;
      gl.attachShader(program, vs);
      gl.attachShader(program, fs);
      gl.linkProgram(program);
      createdPrograms.push(program);
      const uniforms: Record<string, WebGLUniformLocation | null> = {};
      const count = gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS) as number;
      for (let i = 0; i < count; i++) {
        const info = gl.getActiveUniform(program, i);
        if (info) {
          uniforms[info.name] = gl.getUniformLocation(program, info.name);
        }
      }
      return { program, uniforms };
    };

    const baseVertexShader = compileShader(
      gl.VERTEX_SHADER,
      `
      precision highp float;
      attribute vec2 aPosition;
      varying vec2 vUv;
      varying vec2 vL;
      varying vec2 vR;
      varying vec2 vT;
      varying vec2 vB;
      uniform vec2 texelSize;
      void main () {
        vUv = aPosition * 0.5 + 0.5;
        vL = vUv - vec2(texelSize.x, 0.0);
        vR = vUv + vec2(texelSize.x, 0.0);
        vT = vUv + vec2(0.0, texelSize.y);
        vB = vUv - vec2(0.0, texelSize.y);
        gl_Position = vec4(aPosition, 0.0, 1.0);
      }
    `
    );

    const clearProgram = createProgram(
      baseVertexShader,
      compileShader(
        gl.FRAGMENT_SHADER,
        `
        precision mediump float;
        precision mediump sampler2D;
        varying highp vec2 vUv;
        uniform sampler2D uTexture;
        uniform float value;
        void main () {
          gl_FragColor = value * texture2D(uTexture, vUv);
        }
      `
      )
    );

    const splatProgram = createProgram(
      baseVertexShader,
      compileShader(
        gl.FRAGMENT_SHADER,
        `
        precision highp float;
        precision highp sampler2D;
        varying vec2 vUv;
        uniform sampler2D uTarget;
        uniform float aspectRatio;
        uniform vec3 color;
        uniform vec2 point;
        uniform float radius;
        void main () {
          vec2 p = vUv - point.xy;
          p.x *= aspectRatio;
          vec3 splat = exp(-dot(p, p) / radius) * color;
          vec3 base = texture2D(uTarget, vUv).xyz;
          gl_FragColor = vec4(base + splat, 1.0);
        }
      `
      )
    );

    const advectionProgram = createProgram(
      baseVertexShader,
      compileShader(
        gl.FRAGMENT_SHADER,
        `
        precision highp float;
        precision highp sampler2D;
        varying vec2 vUv;
        uniform sampler2D uVelocity;
        uniform sampler2D uSource;
        uniform vec2 texelSize;
        uniform vec2 dyeTexelSize;
        uniform float dt;
        uniform float dissipation;
        vec4 bilerp (sampler2D sam, vec2 uv, vec2 tsize) {
          vec2 st = uv / tsize - 0.5;
          vec2 iuv = floor(st);
          vec2 fuv = fract(st);
          vec4 a = texture2D(sam, (iuv + vec2(0.5, 0.5)) * tsize);
          vec4 b = texture2D(sam, (iuv + vec2(1.5, 0.5)) * tsize);
          vec4 c = texture2D(sam, (iuv + vec2(0.5, 1.5)) * tsize);
          vec4 d = texture2D(sam, (iuv + vec2(1.5, 1.5)) * tsize);
          return mix(mix(a, b, fuv.x), mix(c, d, fuv.x), fuv.y);
        }
        void main () {
          #ifdef MANUAL_FILTERING
            vec2 coord = vUv - dt * bilerp(uVelocity, vUv, texelSize).xy * texelSize;
            vec4 result = bilerp(uSource, coord, dyeTexelSize);
          #else
            vec2 coord = vUv - dt * texture2D(uVelocity, vUv).xy * texelSize;
            vec4 result = texture2D(uSource, coord);
          #endif
          float decay = 1.0 + dissipation * dt;
          gl_FragColor = result / decay;
        }
      `,
        supportLinearFiltering ? undefined : ["MANUAL_FILTERING"]
      )
    );

    const divergenceProgram = createProgram(
      baseVertexShader,
      compileShader(
        gl.FRAGMENT_SHADER,
        `
        precision mediump float;
        precision mediump sampler2D;
        varying highp vec2 vUv;
        varying highp vec2 vL;
        varying highp vec2 vR;
        varying highp vec2 vT;
        varying highp vec2 vB;
        uniform sampler2D uVelocity;
        void main () {
          float L = texture2D(uVelocity, vL).x;
          float R = texture2D(uVelocity, vR).x;
          float T = texture2D(uVelocity, vT).y;
          float B = texture2D(uVelocity, vB).y;
          vec2 C = texture2D(uVelocity, vUv).xy;
          if (vL.x < 0.0) { L = -C.x; }
          if (vR.x > 1.0) { R = -C.x; }
          if (vT.y > 1.0) { T = -C.y; }
          if (vB.y < 0.0) { B = -C.y; }
          float div = 0.5 * (R - L + T - B);
          gl_FragColor = vec4(div, 0.0, 0.0, 1.0);
        }
      `
      )
    );

    const curlProgram = createProgram(
      baseVertexShader,
      compileShader(
        gl.FRAGMENT_SHADER,
        `
        precision mediump float;
        precision mediump sampler2D;
        varying highp vec2 vUv;
        varying highp vec2 vL;
        varying highp vec2 vR;
        varying highp vec2 vT;
        varying highp vec2 vB;
        uniform sampler2D uVelocity;
        void main () {
          float L = texture2D(uVelocity, vL).y;
          float R = texture2D(uVelocity, vR).y;
          float T = texture2D(uVelocity, vT).x;
          float B = texture2D(uVelocity, vB).x;
          float vorticity = R - L - T + B;
          gl_FragColor = vec4(0.5 * vorticity, 0.0, 0.0, 1.0);
        }
      `
      )
    );

    const vorticityProgram = createProgram(
      baseVertexShader,
      compileShader(
        gl.FRAGMENT_SHADER,
        `
        precision highp float;
        precision highp sampler2D;
        varying vec2 vUv;
        varying vec2 vL;
        varying vec2 vR;
        varying vec2 vT;
        varying vec2 vB;
        uniform sampler2D uVelocity;
        uniform sampler2D uCurl;
        uniform float curl;
        uniform float dt;
        void main () {
          float L = texture2D(uCurl, vL).x;
          float R = texture2D(uCurl, vR).x;
          float T = texture2D(uCurl, vT).x;
          float B = texture2D(uCurl, vB).x;
          float C = texture2D(uCurl, vUv).x;
          vec2 force = 0.5 * vec2(abs(T) - abs(B), abs(R) - abs(L));
          force /= length(force) + 0.0001;
          force *= curl * C;
          force.y *= -1.0;
          vec2 velocity = texture2D(uVelocity, vUv).xy;
          velocity += force * dt;
          velocity = min(max(velocity, -1000.0), 1000.0);
          gl_FragColor = vec4(velocity, 0.0, 1.0);
        }
      `
      )
    );

    const pressureProgram = createProgram(
      baseVertexShader,
      compileShader(
        gl.FRAGMENT_SHADER,
        `
        precision mediump float;
        precision mediump sampler2D;
        varying highp vec2 vUv;
        varying highp vec2 vL;
        varying highp vec2 vR;
        varying highp vec2 vT;
        varying highp vec2 vB;
        uniform sampler2D uPressure;
        uniform sampler2D uDivergence;
        void main () {
          float L = texture2D(uPressure, vL).x;
          float R = texture2D(uPressure, vR).x;
          float T = texture2D(uPressure, vT).x;
          float B = texture2D(uPressure, vB).x;
          float divergence = texture2D(uDivergence, vUv).x;
          float pressure = (L + R + B + T - divergence) * 0.25;
          gl_FragColor = vec4(pressure, 0.0, 0.0, 1.0);
        }
      `
      )
    );

    const gradientSubtractProgram = createProgram(
      baseVertexShader,
      compileShader(
        gl.FRAGMENT_SHADER,
        `
        precision mediump float;
        precision mediump sampler2D;
        varying highp vec2 vUv;
        varying highp vec2 vL;
        varying highp vec2 vR;
        varying highp vec2 vT;
        varying highp vec2 vB;
        uniform sampler2D uPressure;
        uniform sampler2D uVelocity;
        void main () {
          float L = texture2D(uPressure, vL).x;
          float R = texture2D(uPressure, vR).x;
          float T = texture2D(uPressure, vT).x;
          float B = texture2D(uPressure, vB).x;
          vec2 velocity = texture2D(uVelocity, vUv).xy;
          velocity.xy -= vec2(R - L, T - B);
          gl_FragColor = vec4(velocity, 0.0, 1.0);
        }
      `
      )
    );

    const displayProgram = createProgram(
      baseVertexShader,
      compileShader(
        gl.FRAGMENT_SHADER,
        `
        precision highp float;
        precision highp sampler2D;
        varying vec2 vUv;
        uniform sampler2D uTexture;
        void main () {
          vec3 c = texture2D(uTexture, vUv).rgb;
          float a = clamp(max(c.r, max(c.g, c.b)) * 1.35, 0.0, 0.72);
          gl_FragColor = vec4(c, a);
        }
      `
      )
    );

    const quadBuf = gl.createBuffer();
    const quadIdx = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, quadBuf);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([-1, -1, -1, 1, 1, 1, 1, -1]),
      gl.STATIC_DRAW
    );
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, quadIdx);
    gl.bufferData(
      gl.ELEMENT_ARRAY_BUFFER,
      new Uint16Array([0, 1, 2, 0, 2, 3]),
      gl.STATIC_DRAW
    );
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.enableVertexAttribArray(0);

    const blit = (target: FBO | null) => {
      if (target == null) {
        gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      } else {
        gl.viewport(0, 0, target.width, target.height);
        gl.bindFramebuffer(gl.FRAMEBUFFER, target.fbo);
      }
      gl.drawElements(gl.TRIANGLES, 6, gl.UNSIGNED_SHORT, 0);
    };

    const createFBO = (
      w: number,
      h: number,
      internalFormat: number,
      format: number,
      type: number,
      param: number
    ): FBO => {
      gl.activeTexture(gl.TEXTURE0);
      const texture = gl.createTexture()!;
      createdTextures.push(texture);
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, param);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, param);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texImage2D(
        gl.TEXTURE_2D,
        0,
        internalFormat,
        w,
        h,
        0,
        format,
        type,
        null
      );

      const fbo = gl.createFramebuffer()!;
      createdFbos.push(fbo);
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.framebufferTexture2D(
        gl.FRAMEBUFFER,
        gl.COLOR_ATTACHMENT0,
        gl.TEXTURE_2D,
        texture,
        0
      );
      gl.viewport(0, 0, w, h);
      gl.clear(gl.COLOR_BUFFER_BIT);

      return {
        texture,
        fbo,
        width: w,
        height: h,
        texelSizeX: 1.0 / w,
        texelSizeY: 1.0 / h,
        attach(id: number) {
          gl.activeTexture(gl.TEXTURE0 + id);
          gl.bindTexture(gl.TEXTURE_2D, texture);
          return id;
        },
      };
    };

    const createDoubleFBO = (
      w: number,
      h: number,
      internalFormat: number,
      format: number,
      type: number,
      param: number
    ): DoubleFBO => {
      let fbo1 = createFBO(w, h, internalFormat, format, type, param);
      let fbo2 = createFBO(w, h, internalFormat, format, type, param);
      return {
        width: w,
        height: h,
        texelSizeX: fbo1.texelSizeX,
        texelSizeY: fbo1.texelSizeY,
        get read() {
          return fbo1;
        },
        set read(v) {
          fbo1 = v;
        },
        get write() {
          return fbo2;
        },
        set write(v) {
          fbo2 = v;
        },
        swap() {
          const tmp = fbo1;
          fbo1 = fbo2;
          fbo2 = tmp;
        },
      };
    };

    const SIM_RESOLUTION = 128;
    const DYE_RESOLUTION = 512;
    const DENSITY_DISSIPATION = 1.15;
    const VELOCITY_DISSIPATION = 0.35;
    const PRESSURE = 0.8;
    const PRESSURE_ITERATIONS = 12;
    const CURL = 24;
    const SPLAT_RADIUS = 0.24;
    const SPLAT_FORCE = 5200;

    const getResolution = (resolution: number) => {
      let aspectRatio = gl.drawingBufferWidth / Math.max(1, gl.drawingBufferHeight);
      if (aspectRatio < 1) aspectRatio = 1 / aspectRatio;
      const min = Math.round(resolution);
      const max = Math.round(resolution * aspectRatio);
      if (gl.drawingBufferWidth > gl.drawingBufferHeight) {
        return { width: max, height: min };
      }
      return { width: min, height: max };
    };

    const resizeCanvas = () => {
      const vw = Math.max(1, window.innerWidth);
      const vh = Math.max(1, window.innerHeight);
      const scale = Math.min(1, 960 / vw);
      const w = Math.max(1, Math.round(vw * scale));
      const h = Math.max(1, Math.round(vh * scale));
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
    };
    resizeCanvas();

    const filtering = supportLinearFiltering ? gl.LINEAR : gl.NEAREST;
    const simRes = getResolution(SIM_RESOLUTION);
    const dyeRes = getResolution(DYE_RESOLUTION);

    const dye = createDoubleFBO(
      dyeRes.width,
      dyeRes.height,
      formatRGBA.internalFormat,
      formatRGBA.format,
      texType,
      filtering
    );
    const velocity = createDoubleFBO(
      simRes.width,
      simRes.height,
      formatRG.internalFormat,
      formatRG.format,
      texType,
      filtering
    );
    const divergence = createFBO(
      simRes.width,
      simRes.height,
      formatR.internalFormat,
      formatR.format,
      texType,
      gl.NEAREST
    );
    const curl = createFBO(
      simRes.width,
      simRes.height,
      formatR.internalFormat,
      formatR.format,
      texType,
      gl.NEAREST
    );
    const pressure = createDoubleFBO(
      simRes.width,
      simRes.height,
      formatR.internalFormat,
      formatR.format,
      texType,
      gl.NEAREST
    );

    const nextThemeColor = (): RgbColor => {
      const pal = paletteRef.current;
      const idx = paletteIdxRef.current % pal.length;
      paletteIdxRef.current += 1;
      return pal[idx];
    };

    const splat = (
      x: number,
      y: number,
      dx: number,
      dy: number,
      color: RgbColor
    ) => {
      gl.useProgram(splatProgram.program);
      gl.uniform1i(splatProgram.uniforms.uTarget, velocity.read.attach(0));
      gl.uniform1f(
        splatProgram.uniforms.aspectRatio,
        canvas.width / Math.max(1, canvas.height)
      );
      gl.uniform2f(splatProgram.uniforms.point, x, y);
      gl.uniform3f(splatProgram.uniforms.color, dx, dy, 0.0);
      gl.uniform1f(
        splatProgram.uniforms.radius,
        (SPLAT_RADIUS / 100.0) *
          (canvas.width > canvas.height
            ? canvas.width / Math.max(1, canvas.height)
            : 1.0)
      );
      blit(velocity.write);
      velocity.swap();

      gl.uniform1i(splatProgram.uniforms.uTarget, dye.read.attach(0));
      gl.uniform3f(splatProgram.uniforms.color, color.r, color.g, color.b);
      blit(dye.write);
      dye.swap();
    };

    const stepPhysics = (dt: number) => {
      gl.disable(gl.BLEND);

      gl.useProgram(curlProgram.program);
      gl.uniform2f(
        curlProgram.uniforms.texelSize,
        velocity.texelSizeX,
        velocity.texelSizeY
      );
      gl.uniform1i(curlProgram.uniforms.uVelocity, velocity.read.attach(0));
      blit(curl);

      gl.useProgram(vorticityProgram.program);
      gl.uniform2f(
        vorticityProgram.uniforms.texelSize,
        velocity.texelSizeX,
        velocity.texelSizeY
      );
      gl.uniform1i(vorticityProgram.uniforms.uVelocity, velocity.read.attach(0));
      gl.uniform1i(vorticityProgram.uniforms.uCurl, curl.attach(1));
      gl.uniform1f(vorticityProgram.uniforms.curl, CURL);
      gl.uniform1f(vorticityProgram.uniforms.dt, dt);
      blit(velocity.write);
      velocity.swap();

      gl.useProgram(divergenceProgram.program);
      gl.uniform2f(
        divergenceProgram.uniforms.texelSize,
        velocity.texelSizeX,
        velocity.texelSizeY
      );
      gl.uniform1i(
        divergenceProgram.uniforms.uVelocity,
        velocity.read.attach(0)
      );
      blit(divergence);

      gl.useProgram(clearProgram.program);
      gl.uniform1i(clearProgram.uniforms.uTexture, pressure.read.attach(0));
      gl.uniform1f(clearProgram.uniforms.value, PRESSURE);
      blit(pressure.write);
      pressure.swap();

      gl.useProgram(pressureProgram.program);
      gl.uniform2f(
        pressureProgram.uniforms.texelSize,
        velocity.texelSizeX,
        velocity.texelSizeY
      );
      gl.uniform1i(pressureProgram.uniforms.uDivergence, divergence.attach(0));
      for (let i = 0; i < PRESSURE_ITERATIONS; i++) {
        gl.uniform1i(
          pressureProgram.uniforms.uPressure,
          pressure.read.attach(1)
        );
        blit(pressure.write);
        pressure.swap();
      }

      gl.useProgram(gradientSubtractProgram.program);
      gl.uniform2f(
        gradientSubtractProgram.uniforms.texelSize,
        velocity.texelSizeX,
        velocity.texelSizeY
      );
      gl.uniform1i(
        gradientSubtractProgram.uniforms.uPressure,
        pressure.read.attach(0)
      );
      gl.uniform1i(
        gradientSubtractProgram.uniforms.uVelocity,
        velocity.read.attach(1)
      );
      blit(velocity.write);
      velocity.swap();

      gl.useProgram(advectionProgram.program);
      gl.uniform2f(
        advectionProgram.uniforms.texelSize,
        velocity.texelSizeX,
        velocity.texelSizeY
      );
      if (!supportLinearFiltering) {
        gl.uniform2f(
          advectionProgram.uniforms.dyeTexelSize,
          velocity.texelSizeX,
          velocity.texelSizeY
        );
      }
      const velId = velocity.read.attach(0);
      gl.uniform1i(advectionProgram.uniforms.uVelocity, velId);
      gl.uniform1i(advectionProgram.uniforms.uSource, velId);
      gl.uniform1f(advectionProgram.uniforms.dt, dt);
      gl.uniform1f(advectionProgram.uniforms.dissipation, VELOCITY_DISSIPATION);
      blit(velocity.write);
      velocity.swap();

      if (!supportLinearFiltering) {
        gl.uniform2f(
          advectionProgram.uniforms.dyeTexelSize,
          dye.texelSizeX,
          dye.texelSizeY
        );
      }
      gl.uniform1i(
        advectionProgram.uniforms.uVelocity,
        velocity.read.attach(0)
      );
      gl.uniform1i(advectionProgram.uniforms.uSource, dye.read.attach(1));
      gl.uniform1f(advectionProgram.uniforms.dissipation, DENSITY_DISSIPATION);
      blit(dye.write);
      dye.swap();
    };

    const renderFrame = () => {
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.enable(gl.BLEND);
      gl.useProgram(displayProgram.program);
      gl.uniform1i(displayProgram.uniforms.uTexture, dye.read.attach(0));
      blit(null);
    };

    // Seed two soft initial swirls
    splat(0.28, 0.42, 180, 90, nextThemeColor());
    splat(0.72, 0.58, -160, 110, nextThemeColor());

    let prevPtrX = -1;
    let prevPtrY = -1;
    let activeColor = nextThemeColor();
    let lastColorRotateAt = performance.now();

    const onPointerMove = (e: PointerEvent) => {
      const nx = e.clientX / Math.max(1, window.innerWidth);
      const ny = 1.0 - e.clientY / Math.max(1, window.innerHeight);
      if (prevPtrX < 0) {
        prevPtrX = nx;
        prevPtrY = ny;
        return;
      }
      const dx = (nx - prevPtrX) * SPLAT_FORCE;
      const dy = (ny - prevPtrY) * SPLAT_FORCE;
      prevPtrX = nx;
      prevPtrY = ny;
      if (Math.abs(dx) < 0.05 && Math.abs(dy) < 0.05) return;
      const now = performance.now();
      if (now - lastColorRotateAt > 900) {
        activeColor = nextThemeColor();
        lastColorRotateAt = now;
      }
      splat(nx, ny, dx, dy, activeColor);
    };

    const onPointerDown = (e: PointerEvent) => {
      const nx = e.clientX / Math.max(1, window.innerWidth);
      const ny = 1.0 - e.clientY / Math.max(1, window.innerHeight);
      const angle = Math.random() * Math.PI * 2;
      splat(
        nx,
        ny,
        Math.cos(angle) * 420,
        Math.sin(angle) * 420,
        nextThemeColor()
      );
    };

    const styleObserver = new MutationObserver(() => {
      paletteRef.current = buildThemePalette(accentHex, accentSecondaryHex);
    });
    styleObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["style"],
    });

    let rafId = 0;
    let isWindowActive = !document.hidden;
    let lastTime = performance.now();
    let lastAmbientAt = performance.now();

    const loop = (now: number) => {
      if (!isWindowActive) {
        rafId = 0;
        return;
      }
      rafId = requestAnimationFrame(loop);

      const rawDt = (now - lastTime) / 1000;
      if (rawDt < 0.024) return;
      lastTime = now;

      const dt = Math.min(rawDt, 0.0166) * (reducedMotion ? 0.5 : 1.0);

      if (!reducedMotion && now - lastAmbientAt > 3200) {
        lastAmbientAt = now;
        const rx = 0.15 + Math.random() * 0.7;
        const ry = 0.2 + Math.random() * 0.6;
        const angle = Math.random() * Math.PI * 2;
        splat(
          rx,
          ry,
          Math.cos(angle) * 260,
          Math.sin(angle) * 260,
          nextThemeColor()
        );
      }

      stepPhysics(dt);
      renderFrame();
    };

    const syncActivity = (active: boolean) => {
      isWindowActive = active && !document.hidden;
      if (isWindowActive && rafId === 0) {
        lastTime = performance.now();
        rafId = requestAnimationFrame(loop);
      } else if (!isWindowActive && rafId !== 0) {
        cancelAnimationFrame(rafId);
        rafId = 0;
      }
    };

    const onVisibility = () => syncActivity(!document.hidden);
    const onFocus = () => syncActivity(true);
    const onBlur = () => syncActivity(false);

    window.addEventListener("resize", resizeCanvas);
    window.addEventListener("pointermove", onPointerMove, { passive: true });
    window.addEventListener("pointerdown", onPointerDown, { passive: true });
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("focus", onFocus);
    window.addEventListener("blur", onBlur);

    if (isWindowActive) {
      rafId = requestAnimationFrame(loop);
    }

    return () => {
      if (rafId !== 0) cancelAnimationFrame(rafId);
      styleObserver.disconnect();
      window.removeEventListener("resize", resizeCanvas);
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("blur", onBlur);

      for (const f of createdFbos) gl.deleteFramebuffer(f);
      for (const t of createdTextures) gl.deleteTexture(t);
      if (quadBuf) gl.deleteBuffer(quadBuf);
      if (quadIdx) gl.deleteBuffer(quadIdx);
      for (const p of createdPrograms) gl.deleteProgram(p);
      for (const s of createdShaders) gl.deleteShader(s);
      gl.getExtension("WEBGL_lose_context")?.loseContext();
    };
  }, [enabled, suspended, reducedMotion, accentHex, accentSecondaryHex]);

  if (!enabled || suspended) {
    return null;
  }

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      style={{
        position: "fixed",
        inset: 0,
        width: "100%",
        height: "100%",
        pointerEvents: "none",
        zIndex: 0,
      }}
    />
  );
}
