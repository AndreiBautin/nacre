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
  SLIME_STIFFNESS,
  SLIME_DAMPING,
} from '../core/simulation';
export const common = /* wgsl */ `
struct Particle { p: vec4f, v: vec4f }
struct Params { a: vec4f, brush: vec4f, delta: vec4f, action: vec4f, eye: vec4f, forward: vec4f, right: vec4f, up: vec4f, settings: vec4f, surface: vec4f, optics: vec4f }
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
@group(0) @binding(5) var<storage, read_write> elasticRest: array<Particle>;
fn stirHash(seed:f32)->f32{return fract(sin(seed*127.1+311.7)*43758.5453);}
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
  if (u.right.w > 5.5) {
    let rest=elasticRest[id.x].p.xyz;
    // Physical settling plus small local impulses, never whole-body scaling.
    force=force*.08+vec3f(0,-${GRAVITY}*.92*u.a.z,0)+(rest-p)*${SLIME_STIFFNESS}.0-v*${SLIME_DAMPING}.0;
    if(u.action.z>.5){
      for(var zone=0u;zone<2u;zone++){
        let phase=u.up.w/3.4+f32(zone)*.5;
        let beat=floor(phase)+f32(zone)*137.0;
        let centre=elasticRest[min(u32(stirHash(beat)*u.a.x),u32(u.a.x)-1u)].p.xyz;
        let raw=centre*.8+vec3f(stirHash(beat+2.0)-.5,stirHash(beat+3.0)-.5,stirHash(beat+4.0)-.5)*.7;
        let axis=raw/max(length(raw),.01);
        let envelope=pow(sin(fract(phase)*3.14159265),2.0);
        let gap=rest-centre;
        force+=axis*1.8*envelope*exp(-dot(gap,gap)/.28);
      }
    }
  }
  v = (v + clamp(force, vec3f(-100), vec3f(100)) * dt) * exp(-${DAMPING} * dt);
  if (u.action.x > .5 && weight > 0.0) {
    if (u.a.w == 1.0) {
      let pull=u.delta.xyz*weight*u.delta.w;
      p += pull; v *= .6;
      if(u.right.w>5.5){elasticRest[id.x].p=vec4f(clamp(elasticRest[id.x].p.xyz+pull,vec3f(-2.65),vec3f(2.65)),0);}
    }
    if (u.a.w == 2.0) {
      let axis = normalize(u.right.xyz);
      let side = select(-1.0, 1.0, dot(p - u.brush.xyz, axis) >= 0.0);
      v += axis * side * weight * dt * 32.0 * u.delta.w;
      if(u.right.w>5.5){elasticRest[id.x].p=vec4f(clamp(elasticRest[id.x].p.xyz+axis*side*weight*dt*.8*u.delta.w,vec3f(-2.65),vec3f(2.65)),0);}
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
    let voxel=u32(c.x + c.y * ${FIELD_SIZE} + c.z * ${FIELD_SIZE * FIELD_SIZE})*4u;
    atomicAdd(&field[voxel], value);
    if(particles[id.x].p.w>.5){atomicAdd(&field[voxel+1u],value);}
    if(u.optics.w>.5){
      if(particles[id.x].v.x>.5 && particles[id.x].v.x<1.5){atomicAdd(&field[voxel+2u],value);}
      if(particles[id.x].v.x>1.5){atomicAdd(&field[voxel+3u],value);}
    }
  } } }
}
`;
export const volumeShader = /* wgsl */ `
@group(0) @binding(0) var<storage, read> field: array<u32>;
@group(0) @binding(1) var volume: texture_storage_3d<rgba16float, write>;
@compute @workgroup_size(4,4,4) fn main(@builtin(global_invocation_id) id: vec3u) {
  let voxel=(id.x + id.y * ${FIELD_SIZE}u + id.z * ${FIELD_SIZE * FIELD_SIZE}u)*4u;
  let density=f32(field[voxel])/2048.0;
  let frozen=f32(field[voxel+1u])/max(1.0,f32(field[voxel]));
  let total=max(1.0,f32(field[voxel]));
  textureStore(volume, id, vec4f(density,frozen,f32(field[voxel+2u])/total,f32(field[voxel+3u])/total));
}
`;
/**
 * Playground-only backdrop: the portfolio's flat #030907, expressed as the
 * linear pre-tone colour that this file's ACES fit and 1/2.2 encode map back
 * to display bytes [3, 9, 7]. Shared with material-shaders.ts so both
 * playground paths agree. The archive's background() is separate.
 */
export const PORTFOLIO_BACKDROP_RGB = [3, 9, 7] as const;
export const portfolioBackdrop = /* wgsl */ `
fn portfolioBackdrop()->vec3f {
  let display=vec3f(${PORTFOLIO_BACKDROP_RGB.map((c) => `${c}.0`).join(',')})/255.0;
  let y=pow(display,vec3f(2.2));
  let a=2.51-2.43*y;
  let b=.03-.59*y;
  let c=-.14*y;
  return (-b+sqrt(b*b-4.0*a*c))/(2.0*a);
}`;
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
  let e=select(.035,.05,u.optics.z>.5);
  let gradient=vec3f(density(p-vec3f(e,0,0))-density(p+vec3f(e,0,0)),density(p-vec3f(0,e,0))-density(p+vec3f(0,e,0)),density(p-vec3f(0,0,e))-density(p+vec3f(0,0,e)));
  return gradient/max(length(gradient),.00001);
}
fn environment(d: vec3f, rough: f32) -> vec3f {
  var col = mix(vec3f(.008,.012,.022), vec3f(.075,.11,.18), smoothstep(-.5,.9,d.y));
  let top=max(.03,abs(d.y));
  let softness=.05+rough*.24;
  let key=(1.0-smoothstep(.32,.32+softness,abs(d.x/top+.45)))*(1.0-smoothstep(1.05,1.05+softness,abs(d.z/top-.2)))*smoothstep(.05,.18,d.y);
  let side=pow(max(0.0,dot(d,normalize(vec3f(1.0,.5,-.6)))),mix(40.0,8.0,rough));
  let rim=pow(max(0.0,dot(d,normalize(vec3f(-.8,.6,-.6)))),mix(65.0,12.0,rough));
  col+=vec3f(.85,.92,1.0)*key*3.4;
  col+=vec3f(.83,.9,1.0)*side*2.3;
  col+=vec3f(1.0)*rim*2.0;
  return col*u.eye.w;
}
${portfolioBackdrop}
fn backgroundAt(ro: vec3f, rd: vec3f, floorY: f32) -> vec3f {
  return portfolioBackdrop();
}
fn background(ro: vec3f, rd: vec3f) -> vec3f {
  var col=mix(vec3f(.004,.007,.014),vec3f(.018,.028,.052),smoothstep(-.5,.8,rd.y));
  if(abs(rd.y)>.00001){
    let t=(-1.42-ro.y)/rd.y;
    if(t>0.0){
      let p=ro+rd*t;
      let radius=length(p.xz);
      let stage=1.0-smoothstep(2.05,2.075,radius);
      let floor=vec3f(.010,.015,.025)+vec3f(.008)*exp(-radius*radius*.06);
      let pedestal=vec3f(.008,.012,.020)+vec3f(.008)*smoothstep(0.0,2.0,radius);
      col=mix(floor,pedestal,stage);
      let rim=smoothstep(2.025,2.04,radius)*(1.0-smoothstep(2.045,2.065,radius));
      col+=vec3f(.045,.065,.095)*rim;
      let shadow=exp(-dot(p.xz,p.xz)*1.3)*.45;
      col*=1.0-shadow;
    }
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
  var col = select(background(ro,rd), backgroundAt(ro,rd,-1.25), u.optics.z>.5);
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
    } else if (mat < 3.5) {
      let iridescence = mix(vec3f(.52,.69,.85),vec3f(.74,.62,.88),.5+.5*cos(nv*9.0));
      let light = .25 + .75*max(0.0,dot(n,normalize(vec3f(-1,2,1))));
      col = vec3f(.61,.66,.74)*light + iridescence*.19 + env*.32;
    } else if (mat < 4.5) {
      // Moving reflection normals create liquid-metal ripples without moving particles.
      let time=u.up.w;
      let ripple=vec3f(sin(p.y*8.0+p.z*3.0-time*1.3),sin(p.z*7.0+p.x*4.0+time*.9),cos(p.x*8.0-p.y*3.0-time*1.1));
      let flowed=normalize(n+ripple*.22);
      let reflectedFlow=environment(reflect(rd,flowed),.12);
      let ribbon=pow(.5+.5*sin(p.y*10.0+p.x*3.0-time*1.6+sin(p.z*5.0+time*.7)),5.0);
      let rim=pow(1.0-max(0.0,dot(flowed,-rd)),3.0);
      col=reflectedFlow*vec3f(.77,.86,.98)+vec3f(.035,.055,.085)+vec3f(.06,.13,.18)*ribbon+vec3f(.10,.14,.23)*rim;
    } else if (mat < 5.5) {
      let time=u.up.w;
      let flow=p.y*4.8+p.x*2.4+sin(p.z*4.0+p.y*2.0-time*.65)*1.4-time*.85;
      let ribbon=.5+.5*sin(flow);
      let tint=mix(vec3f(.025,.38,.43),vec3f(.39,.12,.57),ribbon);
      let shimmer=pow(.5+.5*sin(flow*2.0+nv*7.0),8.0);
      let flowed=normalize(n+vec3f(sin(flow),cos(flow*1.3),sin(flow*.7))*.10);
      let light=.36+.64*max(0.0,dot(n,normalize(vec3f(-1,2,1))));
      col=tint*light+environment(reflect(rd,flowed),.24)*.38+vec3f(.08,.34,.36)*shimmer;
    } else {
      let inside=refract(rd,n,1.0/1.35);
      var thickness=.035;
      for(var k=0;k<44;k++){if(density(p+inside*thickness)<iso){break;}thickness+=.035;}
      let exitPoint=p+inside*thickness;
      var transmitted=refract(inside,-normalAt(exitPoint),1.35);
      if(length(transmitted)<.01){transmitted=reflect(inside,-normalAt(exitPoint));}
      let absorption=exp(-vec3f(1.2,.30,.85)*thickness*1.8);
      let behind=background(exitPoint+transmitted*.03,transmitted)*absorption;
      let light=.48+.52*max(0.0,dot(n,normalize(vec3f(-1,2,1))));
      let body=vec3f(.08,.42,.20)*(1.0-exp(-thickness*4.0))*light;
      let fresnel=.022+.978*pow(1.0-nv,5.0);
      col=mix(behind*.8+body,environment(reflected,.30),fresnel)+environment(reflected,.3)*.025;
    }
    if(u.optics.z>.5){
      var base=u.surface.xyz;
      var roughness=u.surface.w;
      var transmission=u.optics.y;
      if(u.optics.w>.5){
        let mixWeights=textureSampleLevel(volume,samp,(p+3.0)/6.0,0).zw;
        let clay=clamp(mixWeights.x,0.0,1.0);
        let ice=clamp(mixWeights.y,0.0,1.0-clay);
        let slime=1.0-clay-ice;
        let fired=clamp(u.action.w,0.0,1.0);
        base=vec3f(.055,.4,.24)*slime+mix(vec3f(.34,.25,.43),vec3f(.5,.19,.09),fired)*clay+vec3f(.55,.82,.94)*ice;
        roughness=.12*slime+mix(.65,.48,fired)*clay+.055*ice;
        transmission=.88*slime+mix(.92,.98,smoothstep(.6,.7,u.action.z))*ice;
      }
      let reflectedLight=environment(reflected,roughness);
      let fresnel=.035+.965*pow(1.0-nv,5.0);
      let diffuse=.18+.82*max(0.0,dot(n,normalize(vec3f(-1,2,1))));
      let gloss=pow(1.0-clamp(roughness,0.0,1.0),4.0);
      let dielectric=base*diffuse+reflectedLight*(.04+fresnel*.5)*gloss;
      let metallic=reflectedLight*mix(base,vec3f(1),pow(1.0-nv,5.0));
      col=mix(dielectric,metallic,u.optics.x);
      // Crystalline ice: high transmission, low roughness, dielectric. Slime stays
      // on the branch below (roughness 0.12). March stays capped at 44 steps.
      let crystal=transmission>0.5 && u.optics.x<0.2 && roughness<0.09;
      if(crystal){
        let eta=1.0/1.31;
        var insideDir=refract(rd,n,eta);
        if(length(insideDir)<.01){insideDir=reflect(rd,n);}
        var thickness=.02;
        var left=false;
        for(var k=0;k<44;k++){
          if(density(p+insideDir*thickness)<iso){left=true;break;}
          thickness+=.035;
        }
        let exitPoint=p+insideDir*thickness;
        var outDir=refract(insideDir,-normalAt(exitPoint),1.31);
        if(length(outDir)<.01){outDir=reflect(insideDir,-normalAt(exitPoint));}
        let absorb=exp(-vec3f(.62,.28,.08)*thickness);
        var behind=backgroundAt(exitPoint+outDir*.04,outDir,-1.25);
        if(!left){behind=vec3f(.03,.07,.11);}
        let scatter=vec3f(.42,.62,.78)*(1.0-exp(-thickness*1.35))*.42;
        let sharp=pow(max(0.0,dot(n,normalize(normalize(vec3f(-.55,.92,.32))-rd))),mix(160.0,48.0,roughness));
        let rim=pow(1.0-nv,4.0);
        col=mix(behind*absorb+scatter,reflectedLight,fresnel*.85+.04);
        col+=vec3f(.75,.88,1.0)*sharp*.55+vec3f(.55,.75,.95)*rim*.22;
      } else if(transmission>.01){
        let inside=refract(rd,n,1.0/1.36);
        var thickness=.035;
        for(var k=0;k<44;k++){if(density(p+inside*thickness)<iso){break;}thickness+=.035;}
        let absorb=exp(-(vec3f(1)-base)*thickness*2.0);
        let transmitted=backgroundAt(p+inside*thickness,inside,-1.25)*absorb+base*(1.0-exp(-thickness*2.2))*diffuse*.65;
        col=mix(col,mix(transmitted,reflectedLight,fresnel),transmission);
      }
    }
    col *= .85 + .15*smoothstep(-1.3,.1,p.y);
    if(u.settings.x<.5 && (u.a.w==3.0 || u.a.w==4.0)){
      let frozen=textureSampleLevel(volume,samp,(p+3.0)/6.0,0).y;
      col=mix(col,col*vec3f(.8,.95,1.1)+vec3f(.02,.045,.08),frozen*.55);
    }
  }
  // The playground backdrop stays flat so it meets the portfolio exactly.
  let vignette = select(1.0 - .18 * dot(uv-.5,uv-.5), 1.0, !hit && u.optics.z>.5);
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
