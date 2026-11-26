export const materialShader = /* wgsl */ `
struct Params { eye:vec4f, forward:vec4f, right:vec4f, up:vec4f, settings:vec4f }
struct Point { p:vec4f, color:vec4f }
@group(0) @binding(0) var<uniform> u:Params;
@group(0) @binding(1) var<storage,read> points:array<Point>;
struct Vertex { @builtin(position) clip:vec4f, @location(0) uv:vec2f, @location(1) world:vec3f, @location(2) color:vec4f, @location(3) radius:f32 }
fn project(p:vec3f)->vec4f {
  let relative=p-u.eye.xyz;
  let depth=max(.055,dot(relative,u.forward.xyz));
  return vec4f(dot(relative,u.right.xyz)/(.4142*u.forward.w),dot(relative,u.up.xyz)/.4142,depth*.999-.05,depth);
}
@vertex fn pointVertex(@builtin(vertex_index) v:u32,@builtin(instance_index) i:u32)->Vertex {
  let corner=array<vec2f,6>(vec2f(-1,-1),vec2f(1,-1),vec2f(-1,1),vec2f(-1,1),vec2f(1,-1),vec2f(1,1))[v];
  let point=points[i];
  let p=point.p.xyz+(u.right.xyz*corner.x+u.up.xyz*corner.y)*point.p.w;
  return Vertex(project(p),corner,point.p.xyz,point.color,point.p.w);
}
@vertex fn meshVertex(@builtin(vertex_index) v:u32)->Vertex {
  let point=points[v];
  return Vertex(project(point.p.xyz),vec2f(0),point.p.xyz,point.color,point.p.w);
}
fn tone(c:vec3f)->vec3f {
  let v=max(c,vec3f(0));
  return pow(clamp((v*(2.51*v+.03))/(v*(2.43*v+.59)+.14),vec3f(0),vec3f(1)),vec3f(1.0/2.2));
}
fn room(d:vec3f,rough:f32)->vec3f {
  let key=pow(max(0.0,dot(d,normalize(vec3f(-.65,1.0,.4)))),mix(80.0,5.0,rough));
  let rim=pow(max(0.0,dot(d,normalize(vec3f(1.0,.4,-.8)))),mix(110.0,9.0,rough));
  return vec3f(.018,.028,.045)+vec3f(.8,.9,1)*key*3.0+vec3f(.45,.6,.9)*rim*2.0;
}
fn lighting(p:vec3f,n:vec3f,base:vec3f)->vec3f {
  let view=normalize(u.eye.xyz-p);
  let nv=abs(dot(n,view));
  let fresnel=.035+.965*pow(1.0-nv,5.0);
  let env=room(reflect(-view,n),u.right.w);
  let diffuse=.2+.8*max(0.0,dot(n,normalize(vec3f(-1,2,1))));
  let soft=base*diffuse+env*(.06+fresnel*.5)*(1.0-u.right.w*.6);
  let metal=env*mix(base,vec3f(1),pow(1.0-nv,5.0));
  return mix(soft,metal,u.up.w);
}
struct Fragment { @location(0) color:vec4f, @builtin(frag_depth) depth:f32 }
@fragment fn pointFragment(v:Vertex)->Fragment {
  let d=dot(v.uv,v.uv);
  if(d>1.0){discard;}
  let z=sqrt(max(0.0,1.0-d));
  let n=normalize(u.right.xyz*v.uv.x+u.up.xyz*v.uv.y-u.forward.xyz*z);
  let p=v.world+n*v.radius;
  var color=lighting(p,n,v.color.xyz);
  var alpha=u.settings.y;
  if(u.settings.x>1.5 && u.settings.x<2.5){
    let rim=pow(1.0-z,2.0);
    color=room(reflect(normalize(p-u.eye.xyz),n),.12)*(.12+rim)+v.color.xyz*.12;
    alpha=(.06+rim*.65)*u.settings.y;
  }
  if(u.settings.x>2.5 && u.settings.x<3.5){
    alpha=pow(1.0-d,2.0)*u.settings.y*.32;
    color=v.color.xyz*(.7+.3*z);
  }
  if(u.settings.x>3.5){color=v.color.xyz*(.65+.65*z)+vec3f(.03,.07,.09);alpha=1.0;}
  let depth=clamp(.999-.05/max(.055,dot(p-u.eye.xyz,u.forward.xyz)),0.0,1.0);
  return Fragment(vec4f(tone(color),alpha),depth);
}
@fragment fn meshFragment(v:Vertex)->@location(0) vec4f {
  var n=normalize(cross(dpdx(v.world),dpdy(v.world)));
  if(dot(n,u.eye.xyz-v.world)<0.0){n=-n;}
  let c=lighting(v.world,n,v.color.xyz);
  let edge=pow(1.0-abs(dot(n,normalize(u.eye.xyz-v.world))),3.0);
  return vec4f(tone(c+v.color.xyz*edge*.18),1);
}
struct Background { @builtin(position) position:vec4f,@location(0) uv:vec2f }
@vertex fn backgroundVertex(@builtin(vertex_index) i:u32)->Background {
  let uv=vec2f(f32((i<<1u)&2u),f32(i&2u));
  return Background(vec4f(uv*2.0-1.0,.99999,1),uv);
}
@fragment fn backgroundFragment(v:Background)->@location(0) vec4f {
  let xy=(v.uv*2.0-1.0)*vec2f(u.forward.w,1.0);
  let ray=normalize(u.forward.xyz+(u.right.xyz*xy.x+u.up.xyz*xy.y)*.4142);
  var c=mix(vec3f(.004,.007,.014),vec3f(.018,.028,.052),smoothstep(-.5,.8,ray.y));
  if(ray.y<-.001){
    let t=(-1.42-u.eye.y)/ray.y;
    if(t>0.0){
      let p=u.eye.xyz+ray*t;
      let r=length(p.xz);
      c=vec3f(.012,.018,.029)*(1.0-.45*exp(-r*r*.8));
      c+=vec3f(.04,.06,.09)*(smoothstep(2.04,2.05,r)-smoothstep(2.055,2.065,r));
    }
  }
  return vec4f(tone(c),1);
}
`;
