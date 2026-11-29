/** Orthographic SDF of a narrow leaf blade. The UI turns the whole knife in the screen plane. */
export const knifeShader = /* wgsl */ `
struct Uniforms {
  resolution: vec2f,
  tilt: f32,
  cutting: f32,
}

@group(0) @binding(0) var<uniform> u: Uniforms;

struct VsOut {
  @builtin(position) position: vec4f,
  @location(0) uv: vec2f,
}

@vertex
fn vertex(@builtin(vertex_index) index: u32) -> VsOut {
  var positions = array<vec2f, 3>(
    vec2f(-1.0, -1.0),
    vec2f(3.0, -1.0),
    vec2f(-1.0, 3.0),
  );
  let p = positions[index];
  var out: VsOut;
  out.position = vec4f(p, 0.0, 1.0);
  out.uv = vec2f(p.x * 0.5 + 0.5, 0.5 - p.y * 0.5);
  return out;
}

fn twist(p: vec3f, angle: f32) -> vec3f {
  let c = cos(angle);
  let s = sin(angle);
  return vec3f(c * p.x - s * p.z, p.y, s * p.x + c * p.z);
}

fn untwist(n: vec3f, angle: f32) -> vec3f {
  let c = cos(angle);
  let s = sin(angle);
  return vec3f(c * n.x + s * n.z, n.y, -s * n.x + c * n.z);
}

struct Section {
  hw: f32,
  ht: f32,
  grip: f32,
}

fn section(y: f32) -> Section {
  let blade = 118.0;
  if (y <= blade) {
    let t = clamp(y / blade, 0.0, 1.0);
    let peak = sin(pow(t, 0.72) * 3.14159265);
    let hw = max(8.2 * t + 7.0 * peak * (1.0 - 0.35 * smoothstep(0.55, 1.0, t)), 0.04);
    let ht = max((0.4 + 2.5 * peak) * smoothstep(0.0, 0.08, t), 0.05);
    return Section(hw, ht, 0.0);
  }
  let t = clamp((y - blade) / 52.0, 0.0, 1.0);
  let hw = max(mix(8.2, 6.5, smoothstep(0.0, 0.36, t)) * (1.0 - 0.25 * smoothstep(0.62, 1.0, t)), 0.04);
  let ht = max(mix(1.25, 3.05, smoothstep(0.0, 0.36, t)) * (1.0 - 0.2 * t), 0.05);
  return Section(hw, ht, smoothstep(0.0, 0.18, t));
}

fn sd_segment(p: vec2f, a: vec2f, b: vec2f) -> f32 {
  let e = b - a;
  let h = clamp(dot(p - a, e) / max(dot(e, e), 1e-5), 0.0, 1.0);
  return length(p - a - e * h);
}

fn sd_bevel(p: vec2f, hw: f32, ht: f32, grip: f32) -> f32 {
  let q = abs(p);
  let shoulder = mix(0.46, 0.78, grip);
  let face = mix(0.22, 0.08, grip);
  let a = vec2f(hw, 0.0);
  let b = vec2f(hw * mix(0.8, 0.62, grip), ht * shoulder);
  let c = vec2f(hw * face, ht);
  let seg = min(sd_segment(q, a, b), min(sd_segment(q, b, c), sd_segment(q, c, vec2f(0.0, ht))));
  let e0 = b - a;
  let e1 = c - b;
  let e2 = vec2f(0.0, ht) - c;
  let w0 = q - a;
  let w1 = q - b;
  let w2 = q - c;
  let inside = (e0.x * w0.y - e0.y * w0.x) >= -0.02
    && (e1.x * w1.y - e1.y * w1.x) >= -0.02
    && (e2.x * w2.y - e2.y * w2.x) >= -0.02;
  let plane = min(
    abs(e0.x * w0.y - e0.y * w0.x) / max(length(e0), 1e-4),
    min(
      abs(e1.x * w1.y - e1.y * w1.x) / max(length(e1), 1e-4),
      abs(e2.x * w2.y - e2.y * w2.x) / max(length(e2), 1e-4),
    ),
  );
  return select(seg, -plane, inside);
}

fn field(p: vec3f) -> f32 {
  if (p.y < 0.0 || p.y > 170.0) {
    return 48.0;
  }
  let shape = section(p.y);
  let body = sd_bevel(p.xz, shape.hw, shape.ht, shape.grip);
  if (p.y >= 4.0) {
    return body;
  }
  // A round point on the axis stays under the same pixel when the blade twists.
  let point = length(p.xz) - min(1.35, p.y * 2.5);
  return min(body, point);
}

fn gradient(p: vec3f) -> vec3f {
  let e = 0.35;
  let dx = field(p + vec3f(e, 0.0, 0.0)) - field(p - vec3f(e, 0.0, 0.0));
  let dy = field(p + vec3f(0.0, e, 0.0)) - field(p - vec3f(0.0, e, 0.0));
  let dz = field(p + vec3f(0.0, 0.0, e)) - field(p - vec3f(0.0, 0.0, e));
  return normalize(vec3f(dx, dy, dz));
}

// The same ACES fit and display encoding as material-shaders.ts: tool and
// sculpture must share an exposure response, not look like separate artwork.
fn displayTone(c: vec3f) -> vec3f {
  let v = max(c, vec3f(0.0));
  return pow(clamp((v * (2.51 * v + 0.03)) / (v * (2.43 * v + 0.59) + 0.14), vec3f(0.0), vec3f(1.0)), vec3f(1.0 / 2.2));
}

fn shade(local: vec2f) -> vec4f {
  if (local.y < 0.0 || local.y > 172.0 || abs(local.x) > 16.0) {
    return vec4f(0.0);
  }
  var traveled = 0.0;
  var hit = false;
  var at = vec3f(0.0);
  let start = 16.0;
  for (var i = 0; i < 72; i++) {
    let view = vec3f(local.x, local.y, start - traveled);
    let p = twist(view, -u.tilt);
    let distance = field(p);
    if (distance < 0.045) {
      hit = true;
      at = p;
      break;
    }
    traveled += max(distance, 0.035);
    if (traveled > 32.0) {
      break;
    }
  }
  if (!hit) {
    return vec4f(0.0);
  }
  let n = untwist(gradient(at), -u.tilt);
  let shape = section(at.y);
  let light = normalize(vec3f(-0.42, -0.68, 0.6));
  let fill = normalize(vec3f(0.55, -0.12, 0.42));
  let view = normalize(vec3f(0.0, -0.22, 1.0));
  let lambert = clamp(dot(n, light), 0.0, 1.0);
  let soft = clamp(dot(n, fill), 0.0, 1.0);
  let half_vector = normalize(light + view);
  let spec = pow(clamp(dot(n, half_vector), 0.0, 1.0), 46.0);
  let broad = pow(clamp(dot(n, normalize(fill + view)), 0.0, 1.0), 10.0);
  let pearl = vec3f(0.8, 0.86, 0.82);
  let sage = vec3f(0.11, 0.22, 0.18);
  let silver = vec3f(0.66, 0.7, 0.67);
  let grip_color = vec3f(0.035, 0.04, 0.037);
  let facing = clamp(n.z * 0.55 + 0.45, 0.0, 1.0);
  let env = mix(sage, pearl, pow(facing, 1.2));
  let bevel = 0.34 + 0.82 * pow(clamp(n.z, 0.0, 1.0), 0.55);
  let edge = smoothstep(0.12, 0.78, abs(n.x));
  let ao = clamp(0.5 + 0.5 * smoothstep(0.0, shape.ht, shape.ht - abs(at.z)), 0.28, 1.0);
  var color = mix(silver, grip_color, shape.grip);
  color = color * (0.1 + 0.95 * lambert + 0.18 * soft) * bevel * ao;
  color = color * (1.0 - 0.55 * edge) + env * mix(0.28, 0.025, shape.grip);
  color += pearl * spec * (0.7 + u.cutting * 0.05) + sage * broad * 0.22;
  let reflected = reflect(-view, n);
  let stripOffset = (reflected.x + 0.22) / 0.28;
  let studioStrip = exp(-stripOffset * stripOffset) * smoothstep(-0.3, 0.7, reflected.z);
  color += pearl * studioStrip * 0.32 * (1.0 - shape.grip);
  return vec4f(displayTone(color), 1.0);
}

@fragment
fn fragment(@location(0) _uv: vec2f, @builtin(position) coord: vec4f) -> @location(0) vec4f {
  let local = vec2f(coord.x - u.resolution.x * 0.5, coord.y - 12.0);
  // Four subpixel samples preserve the fine bevel and a premultiplied outline
  // without increasing the fixed canvas allocation.
  return 0.25 * (shade(local + vec2f(-0.25, -0.25))
    + shade(local + vec2f(0.25, -0.25))
    + shade(local + vec2f(-0.25, 0.25))
    + shade(local + vec2f(0.25, 0.25)));
}
`;
