import {
  FIELD_SIZE,
  NEIGHBOR_LIMIT,
  REST_DISTANCE,
  SUPPORT_RADIUS,
  PRESSURE,
  COHESION,
  VISCOSITY,
  DAMPING,
  GRAVITY,
} from '../core/simulation';
export const common = /* wgsl */ `
struct Particle { p: vec4f, v: vec4f }
struct Params { a: vec4f, brush: vec4f, delta: vec4f, action: vec4f, eye: vec4f, forward: vec4f, right: vec4f, up: vec4f, settings: vec4f }
@group(0) @binding(0) var<uniform> u: Params;
fn cell(p: vec3f) -> vec3i { return clamp(vec3i(floor((p + 3.0) / .375)), vec3i(0), vec3i(15)); }
fn index(c: vec3i) -> u32 { return u32(c.x + c.y * 16 + c.z * 256); }
fn particleScale(p:Particle)->f32{return select(1.0,p.v.w/.117851,p.v.w>0.0);}
`;
export const gridShader =
  common +
  /* wgsl */ `
@group(0) @binding(1) var<storage, read> particles: array<Particle>;
@group(0) @binding(2) var<storage, read_write> heads: array<atomic<u32>>;
@group(0) @binding(3) var<storage, read_write> links: array<u32>;
@compute @workgroup_size(64) fn main(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= u32(u.a.x)) { return; }
  links[id.x] = atomicExchange(&heads[index(cell(particles[id.x].p.xyz))], id.x + 1u);
}
`;
export const simulationShader =
  common +
  /* wgsl */ `
@group(0) @binding(1) var<storage, read> src: array<Particle>;
@group(0) @binding(2) var<storage, read_write> dst: array<Particle>;
@group(0) @binding(3) var<storage, read> heads: array<u32>;
@group(0) @binding(4) var<storage, read> links: array<u32>;
@compute @workgroup_size(64) fn main(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= u32(u.a.x)) { return; }
  var p = src[id.x].p.xyz;
  var v = src[id.x].v.xyz;
  var frozen = src[id.x].p.w;
  let distBrush = distance(p, u.brush.xyz);
  let weight = pow(max(0.0, 1.0 - distBrush / max(.05, u.brush.w)), 1.1);
  if (u.action.y > .5) { frozen = 1.0; }
  if (u.action.y < -.5) { frozen = 0.0; }
  if (u.action.x > .5 && weight > 0.0) {
    if (u.a.w == 3.0) { frozen = 1.0; }
    if (u.a.w == 4.0) { frozen = 0.0; }
  }
  if (frozen > .5) { dst[id.x] = Particle(vec4f(p, frozen), vec4f(0,0,0,src[id.x].v.w)); return; }
  let dt = u.a.y;
  if (dt <= 0.0) { dst[id.x] = Particle(vec4f(p, frozen), vec4f(v, src[id.x].v.w)); return; }
  var force = vec3f(0, -${GRAVITY} * u.a.z, 0);
  var averageV = vec3f(0); var total = 0.0;
  let c = cell(p);
  for (var z = -1; z <= 1; z++) { for (var y = -1; y <= 1; y++) { for (var x = -1; x <= 1; x++) {
    let nc = c + vec3i(x, y, z);
    if (any(nc < vec3i(0)) || any(nc > vec3i(15))) { continue; }
    var link = heads[index(nc)];
    var visited = 0u;
    loop {
      if (link == 0u || visited >= ${NEIGHBOR_LIMIT}u) { break; }
      let j = link - 1u; link = links[j]; visited++;
      if (j == id.x) { continue; }
      let offset = p - src[j].p.xyz;
      let d = length(offset);
      let sizeScale=(particleScale(src[id.x])+particleScale(src[j]))*.5;
      let support=${SUPPORT_RADIUS}*sizeScale;
      let rest=${REST_DISTANCE}*sizeScale;
      if (d > .00001 && d < support) {
        let n = offset / d;
        if (d < rest) { force += n * (rest - d) * ${PRESSURE}.0; }
        else { force -= n * (support - d) * ${COHESION}.0; }
        let w = max(0.0, 1.0 - d / support);
        averageV += src[j].v.xyz * w; total += w;
      }
    }
  } } }
  if (total > 0.0) { force += (averageV / total - v) * ${VISCOSITY}.0; }
  v = (v + clamp(force, vec3f(-100), vec3f(100)) * dt) * exp(-${DAMPING} * dt);
  if (u.action.x > .5 && weight > 0.0) {
    if (u.a.w == 1.0) { p += u.delta.xyz * weight * u.delta.w; v *= .6; }
    if (u.a.w == 2.0) {
      let axis = normalize(u.right.xyz);
      let side = select(-1.0, 1.0, dot(p - u.brush.xyz, axis) >= 0.0);
      v += axis * side * weight * dt * 32.0 * u.delta.w;
    }
  }
  v = clamp(v, vec3f(-4), vec3f(4));
  p += v * dt;
  let floor = select(-2.6, -1.25, u.a.z > .5);
  if (p.y < floor) { p.y = floor; v.y = abs(v.y) * .12; v.x *= .94; v.z *= .94; }
  let clamped = clamp(p, vec3f(-2.65, floor, -2.65), vec3f(2.65));
  if (any(clamped != p)) { v *= -.1; }
  dst[id.x] = Particle(vec4f(clamped, frozen), vec4f(v, src[id.x].v.w));
}
`;
export const densityShader =
  common +
  /* wgsl */ `
@group(0) @binding(1) var<storage, read> particles: array<Particle>;
@group(0) @binding(2) var<storage, read_write> field: array<atomic<u32>>;
@compute @workgroup_size(64) fn main(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= u32(u.a.x)) { return; }
  let p = particles[id.x].p.xyz;
  let radius=.117851*particleScale(particles[id.x]);
  let reach=i32(ceil(2.5*radius/6.0*${FIELD_SIZE}.0));
  let center = vec3i(floor((p + 3.0) / 6.0 * ${FIELD_SIZE}.0));
  for (var z = -reach; z <= reach; z++) { for (var y = -reach; y <= reach; y++) { for (var x = -reach; x <= reach; x++) {
    let c = center + vec3i(x, y, z);
    if (any(c < vec3i(0)) || any(c >= vec3i(${FIELD_SIZE}))) { continue; }
    let q = (vec3f(c) + .5) / ${FIELD_SIZE}.0 * 6.0 - 3.0;
    let d2 = dot(p-q, p-q);
    let value = u32(exp(-d2/(radius*radius)) * 2048.0);
    let voxel=u32(c.x + c.y * ${FIELD_SIZE} + c.z * ${FIELD_SIZE * FIELD_SIZE})*2u;
    atomicAdd(&field[voxel], value);
    if(particles[id.x].p.w>.5){atomicAdd(&field[voxel+1u],value);}
  } } }
}
`;
export const volumeShader = /* wgsl */ `
@group(0) @binding(0) var<storage, read> field: array<u32>;
@group(0) @binding(1) var volume: texture_storage_3d<rgba16float, write>;
@compute @workgroup_size(4,4,4) fn main(@builtin(global_invocation_id) id: vec3u) {
  let voxel=(id.x + id.y * ${FIELD_SIZE}u + id.z * ${FIELD_SIZE * FIELD_SIZE}u)*2u;
  let density=f32(field[voxel])/2048.0;
  let frozen=f32(field[voxel+1u])/max(1.0,f32(field[voxel]));
  textureStore(volume, id, vec4f(density,frozen,0,1));
}
`;
export const renderShader =
  common +
  /* wgsl */ `
@group(0) @binding(1) var volume: texture_3d<f32>;
@group(0) @binding(2) var samp: sampler;
struct Vertex { @builtin(position) position: vec4f, @location(0) uv: vec2f }
@vertex fn vertex(@builtin(vertex_index) index: u32) -> Vertex {
  let pos = vec2f(f32((index << 1u) & 2u), f32(index & 2u));
  return Vertex(vec4f(pos * 2.0 - 1.0, 0, 1), pos);
}
fn density(p: vec3f) -> f32 { return textureSampleLevel(volume, samp, (p + 3.0) / 6.0, 0).x; }
fn normalAt(p:vec3f)->vec3f {
  let e=.035;
  let gradient=vec3f(density(p-vec3f(e,0,0))-density(p+vec3f(e,0,0)),density(p-vec3f(0,e,0))-density(p+vec3f(0,e,0)),density(p-vec3f(0,0,e))-density(p+vec3f(0,0,e)));
  return gradient/max(length(gradient),.00001);
}
fn environment(d: vec3f, rough: f32) -> vec3f {
  var col = mix(vec3f(.007,.022,.014), vec3f(.10,.16,.12), smoothstep(-.3, .9, d.y));
  let a = normalize(vec3f(-.8, .8, .8));
  let b = normalize(vec3f(1.0, .25, -.7));
  let c = normalize(vec3f(.2, .8, -1.0));
  col += vec3f(.8,1.0,.88) * pow(max(0.0,dot(d,a)), mix(90.0,12.0,rough)) * 5.5;
  col += vec3f(.06,1.0,.23) * pow(max(0.0,dot(d,b)), mix(150.0,20.0,rough)) * 4.0;
  col += vec3f(.7,.95,.85) * pow(max(0.0,dot(d,c)), mix(110.0,15.0,rough)) * 3.5;
  let top = max(.03, abs(d.y));
  let soft = .035 + rough * .2;
  let strip = (1.0-smoothstep(.18,.18+soft,abs(d.x/top+.55))) * (1.0-smoothstep(.9,.9+soft,abs(d.z/top-.1))) * smoothstep(.05,.15,d.y);
  col += vec3f(.86,1.0,.9) * strip * 4.0;
  return col * u.eye.w;
}
fn hash21(p:vec2f)->f32{return fract(sin(dot(p,vec2f(127.1,311.7)))*43758.5453);}
fn codeRain(p:vec2f)->vec3f{
  let uv=p*vec2f(2.9,3.8);
  let cell=floor(uv);
  let local=fract(uv);
  let column=hash21(vec2f(cell.x,3.0));
  let shift=floor(u.up.w*(.5+column));
  let glyph=u32(hash21(cell+vec2f(0,shift))*8.0)%8u;
  let patterns=array<u32,8>(31599u,29850u,29431u,29647u,23497u,31183u,31215u,29257u);
  let x=u32(clamp(floor(local.x*4.0),0.0,3.0));
  let y=u32(clamp(floor(local.y*6.0),0.0,5.0));
  var ink=0.0;
  if(x<3u&&y<5u){ink=f32((patterns[glyph]>>(y*3u+x))&1u);}
  let inset=fract(local*vec2f(4,6));
  ink*=smoothstep(.04,.20,inset.x)*(1.0-smoothstep(.78,.96,inset.x));
  ink*=smoothstep(.04,.20,inset.y)*(1.0-smoothstep(.78,.96,inset.y));
  let phase=fract(p.y*.095+column+u.up.w*(.025+column*.015));
  let trail=pow(phase,5.0);
  let head=pow(phase,45.0);
  let enabled=step(.23,column);
  return (vec3f(.008,.11,.025)*trail+vec3f(.10,.3,.14)*head)*ink*enabled;
}
fn background(ro: vec3f, rd: vec3f) -> vec3f {
  let t = (-1.42 - ro.y) / rd.y;
  var col = vec3f(.0008,.002,.0012) + vec3f(.001,.006,.002)*exp(-abs(rd.y)*8.0);
  let wall=(-7.0-ro.z)/rd.z;
  if(wall>0.0){let p=ro+rd*wall;col+=codeRain(p.xy)*exp(-abs(p.x)*.015)*smoothstep(-2.0,-.5,p.y);}
  if (t > 0.0 && (wall<=0.0 || t<wall)) {
    let p = ro + rd * t;
    let radius = length(p.xz);
    let stage = 1.0 - smoothstep(2.05,2.07,radius);
    let glow = exp(-radius*radius*.18) * .014;
    col=vec3f(.001,.003,.002)+vec3f(.04,1.0,.18)*glow;
    let lattice=abs(fract(p.xz*2.0-.5)-.5);
    let line=1.0-smoothstep(.008,.018+t*.0012,min(lattice.x,lattice.y));
    col+=vec3f(.015,.13,.035)*line*exp(-radius*.12);
    col=mix(col,vec3f(.006,.014,.009)+vec3f(.002,.007,.003)*exp(-radius*radius),stage);
    let ring = smoothstep(2.02,2.035,radius) * (1.0-smoothstep(2.045,2.055,radius));
    col += vec3f(.04,.8,.16)*ring;
    let outer=exp(-abs(radius-2.07)*24.0)*.045;
    col+=vec3f(.04,1.0,.14)*outer;
    let shadow = exp(-dot(p.xz,p.xz)*1.1) * .5;
    col *= 1.0 - shadow;
  }
  return col;
}
fn aces(v: vec3f) -> vec3f { return clamp((v*(2.51*v+.03))/(v*(2.43*v+.59)+.14),vec3f(0),vec3f(1)); }
fn shade(uv:vec2f)->vec3f {
  let xy = (uv * 2.0 - 1.0) * vec2f(u.forward.w,1.0);
  let rd = normalize(u.forward.xyz + (u.right.xyz * xy.x + u.up.xyz * xy.y) * .4142);
  let ro = u.eye.xyz;
  let inv = 1.0 / rd;
  let lo = (-vec3f(2.9) - ro) * inv;
  let hi = (vec3f(2.9) - ro) * inv;
  let mn = min(lo,hi); let mx = max(lo,hi);
  var t = max(0.0, max(mn.x,max(mn.y,mn.z)));
  let end = min(mx.x,min(mx.y,mx.z));
  var hit = false;
  let iso = .75;
  var previous = t;
  for (var i = 0u; i < 256u; i++) {
    if (t > end) { break; }
    let d = density(ro + rd * t);
    if (d > iso) { hit = true; break; }
    previous = t;
    t += select(select(.065,.04,u.settings.x>.5), select(.028,.018,u.settings.x>.5), d > .15);
  }
  var col = background(ro,rd);
  if (hit) {
    var a = previous; var b = t;
    for (var j = 0; j < 5; j++) { let mid = (a+b)*.5; if (density(ro+rd*mid)>iso) { b=mid; } else { a=mid; } }
    t = (a+b)*.5;
    let p = ro + rd*t;
    let n = normalAt(p);
    let nv = max(.001, dot(n,-rd));
    let mat = u.right.w;
    let reflected = reflect(rd,n);
    var rough = .14;
    if (mat > 2.5) { rough = .28; }
    let env = environment(reflected,rough);
    if (mat < .5) {
      let f = vec3f(.65,.7,.75) + (vec3f(1)-vec3f(.65,.7,.75))*pow(1.0-nv,5.0);
      col = env*f + .025;
    } else if (mat < 1.5) {
      let f = vec3f(1.0,.67,.25) + (vec3f(1)-vec3f(1.0,.67,.25))*pow(1.0-nv,5.0);
      col = env*f + vec3f(.025,.014,.004);
    } else if (mat < 2.5) {
      let fresnel = .04 + .96 * pow(1.0-nv,5.0);
      let inside = refract(rd,n,1.0/1.46);
      var thickness=.04;
      for(var k=0;k<60;k++){if(density(p+inside*thickness)<iso){break;}thickness+=.035;}
      let exitPoint=p+inside*thickness;
      let exitNormal=normalAt(exitPoint);
      var transmitted=refract(inside,-exitNormal,1.46);
      if(length(transmitted)<.01){transmitted=reflect(inside,-exitNormal);}
      let absorption=exp(-vec3f(.17,.045,.03)*thickness);
      let behind=background(exitPoint+transmitted*.03,transmitted)*absorption;
      col = mix(behind,env,fresnel);
      col += environment(reflect(rd,normalize(n+vec3f(.035,0,0))),.04)*.018;
    } else {
      let iridescence = .5 + .5*cos(vec3f(0,2.1,4.2)+nv*9.0);
      let light = .25 + .75*max(0.0,dot(n,normalize(vec3f(-1,2,1))));
      col = vec3f(.68,.65,.64)*light + iridescence*.14 + env*.32;
    }
    col *= .85 + .15*smoothstep(-1.3,.1,p.y);
    if(u.settings.x<.5 && (u.a.w==3.0 || u.a.w==4.0)){
      let frozen=textureSampleLevel(volume,samp,(p+3.0)/6.0,0).y;
      col=mix(col,col*vec3f(.65,1.1,.8)+vec3f(.01,.1,.035),frozen*.55);
    }
  }
  let vignette = 1.0 - .18 * dot(uv-.5,uv-.5);
  col = pow(aces(col*vignette),vec3f(1.0/2.2));
  return col;
}
@fragment fn fragment(in:Vertex)->@location(0) vec4f{
  if(u.settings.x<.5 || u.settings.z<1000.0){return vec4f(shade(in.uv),1);}
  let pixel=1.0/u.settings.zw;
  var color=vec3f(0);
  for(var y=0;y<2;y++){for(var x=0;x<2;x++){
    let offset=(vec2f(f32(x),f32(y))-.5)*.5;
    color+=shade(in.uv+offset*pixel);
  }}
  return vec4f(color*.25,1);
}
`;
