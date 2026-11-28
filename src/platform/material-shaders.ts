export const materialShader = /* wgsl */ `
struct Params { eye:vec4f, forward:vec4f, right:vec4f, up:vec4f, settings:vec4f }
struct Point { p:vec4f, color:vec4f }
@group(0) @binding(0) var<uniform> u:Params;
@group(0) @binding(1) var<storage,read> points:array<Point>;
struct Normal { n: vec4f }
@group(0) @binding(2) var<storage, read> normals: array<Normal>;
struct Vertex { @builtin(position) clip:vec4f, @location(0) uv:vec2f, @location(1) world:vec3f, @location(2) color:vec4f, @location(3) radius:f32, @location(4) shaded:vec3f }
fn project(p:vec3f)->vec4f {
  let relative=p-u.eye.xyz;
  let depth=max(.055,dot(relative,u.forward.xyz));
  return vec4f(dot(relative,u.right.xyz)/(.4142*u.forward.w),dot(relative,u.up.xyz)/.4142,depth*.999-.05,depth);
}
@vertex fn pointVertex(@builtin(vertex_index) v:u32,@builtin(instance_index) i:u32)->Vertex {
  let corner=array<vec2f,6>(vec2f(-1,-1),vec2f(1,-1),vec2f(-1,1),vec2f(-1,1),vec2f(1,-1),vec2f(1,1))[v];
  let point=points[i];
  let p=point.p.xyz+(u.right.xyz*corner.x+u.up.xyz*corner.y)*point.p.w;
  return Vertex(project(p),corner,point.p.xyz,point.color,point.p.w,vec3f(0));
}
@vertex fn meshVertex(@builtin(vertex_index) v:u32)->Vertex {
  let point=points[v];
  return Vertex(project(point.p.xyz),vec2f(0),point.p.xyz,point.color,point.p.w,normals[v].n.xyz);
}
fn studioBackdrop(ro:vec3f, rd:vec3f, floorY:f32)->vec3f {
  let y=rd.y;
  let band=y+.24*rd.x-.18*sin(rd.z*2.4+rd.x*1.8);
  var col=mix(vec3f(.004,.008,.018),vec3f(.022,.034,.062),smoothstep(-1.05,.92,band));
  col=mix(col,vec3f(.003,.005,.012),smoothstep(.22,1.0,rd.x*rd.x+rd.z*rd.z));
  let fold=sin(dot(rd,vec3f(1.15,.55,-.72))+band*1.8);
  let fold2=sin(dot(rd,vec3f(-.48,.92,.66))*1.6+band);
  let satin=smoothstep(-.25,.78,fold)*.62+smoothstep(-.05,.9,fold2)*.38;
  col+=vec3f(.020,.030,.034)*satin;
  let teal=exp(-(band+.16)*(band+.16)*8.0)*exp(-(rd.z-.28)*(rd.z-.28)*2.6);
  let lilac=exp(-(band-.30)*(band-.30)*7.0)*exp(-(rd.x+.22)*(rd.x+.22)*2.8);
  col+=vec3f(.016,.058,.050)*teal;
  col+=vec3f(.056,.018,.064)*lilac;
  let sheen=exp(-band*band*3.6);
  col+=vec3f(.012,.016,.022)*sheen*(.35+.65*satin);
  if(rd.y<-.02){
    let t=(floorY-ro.y)/rd.y;
    if(t>0.0){
      let p=ro+rd*t;
      let pool=exp(-dot(p.xz,p.xz)*.10);
      let weight=1.0-smoothstep(-.50,-.02,rd.y);
      col*=1.0-pool*.62*weight;
      col+=vec3f(.006,.009,.015)*exp(-dot(p.xz,p.xz)*.028)*weight*(1.0-pool);
    }
  }
  return col;
}
fn tone(c:vec3f)->vec3f {
  let v=max(c,vec3f(0));
  return pow(clamp((v*(2.51*v+.03))/(v*(2.43*v+.59)+.14),vec3f(0),vec3f(1)),vec3f(1.0/2.2));
}
fn room(d:vec3f,rough:f32)->vec3f {
  let sky=mix(vec3f(.02,.03,.05),vec3f(.09,.12,.18),smoothstep(-.2,.85,d.y));
  let key=pow(max(0.0,dot(d,normalize(vec3f(-.55,.92,.32)))),mix(22.0,4.5,rough));
  let fill=pow(max(0.0,dot(d,normalize(vec3f(.72,.38,-.55)))),mix(26.0,5.0,rough));
  let rim=pow(max(0.0,dot(d,normalize(vec3f(-.2,.25,-.95)))),mix(70.0,10.0,rough));
  return sky+vec3f(.82,.9,1)*key*2.4+vec3f(.55,.68,.95)*fill*1.15+vec3f(.7,.8,1)*rim*1.3;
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
    let film=0.5+0.5*cos(vec3f(0.0,2.1,4.2)+z*11.0+v.radius*40.0);
    let rim=pow(1.0-z,1.8);
    let body=v.color.xyz*(0.7+0.45*z);
    let glint=pow(max(0.0,dot(n,normalize(vec3f(-.45,1.0,.3)))),36.0);
    let spec=room(reflect(normalize(p-u.eye.xyz),n),.12);
    color=body*(.82+.22*z)+film*rim*vec3f(.7,.34,.46)+spec*(.2+glint*.85)+vec3f(.85,.95,1.0)*glint*.25;
    alpha=clamp((.62+.38*u.settings.y)*(.94+.06*z),0.0,1.0);
  }
  if(u.settings.x>2.5 && u.settings.x<3.5){
    let fall=exp(-d*1.55);
    alpha=pow(max(0.0,1.0-d),2.4)*u.settings.y*.2;
    let core=v.color.xyz*(.38+.42*fall);
    color=mix(vec3f(.07,.065,.12),core,.82)+vec3f(.025,.02,.055)*fall;
  }
  if(u.settings.x>3.5){
    let rim=pow(1.0-z,1.7);
    let lambert=.42+.58*z;
    if(u.up.w>0.5){
      let spec=pow(max(0.0,dot(n,normalize(vec3f(-.45,1.0,.3)))),22.0);
      color=v.color.xyz*(.5+.75*z)+vec3f(.42,.48,.58)*spec;
    } else {
      let spec=pow(max(0.0,dot(n,normalize(vec3f(-.4,.95,.25)))),42.0)*(1.0-u.right.w);
      color=v.color.xyz*lambert*(1.0-rim*.62)+vec3f(.95,.9,.78)*spec*.7;
    }
    alpha=1.0;
  }
  let depth=clamp(.999-.05/max(.055,dot(p-u.eye.xyz,u.forward.xyz)),0.0,1.0);
  return Fragment(vec4f(tone(color),alpha),depth);
}
@fragment fn meshFragment(v:Vertex)->@location(0) vec4f {
  var face=normalize(cross(dpdx(v.world),dpdy(v.world)));
  if(dot(face,u.eye.xyz-v.world)<0.0){face=-face;}
  var n=face;
  if(dot(v.shaded,v.shaded)>0.25){
    n=normalize(v.shaded);
    if(dot(n,u.eye.xyz-v.world)<0.0){n=-n;}
  }
  let view=normalize(u.eye.xyz-v.world);
  var c=lighting(v.world,n,v.color.xyz);
  let transmit=u.eye.w;
  // Only strongly transmissive meshes take the glassy path. Silk (0.06) stays satin.
  if(transmit>0.45 && u.up.w<0.35){
    let eta=1.0/1.31;
    var refr=refract(-view,n,eta);
    if(dot(refr,refr)<.0001){refr=reflect(-view,n);}
    let fresnel=.04+.96*pow(1.0-abs(dot(n,view)),5.0);
    let reflected=room(reflect(-view,n),u.right.w*.5);
    let beer=exp(-vec3f(.08,.04,.02)*1.15);
    let icy=room(refr,.05)*mix(vec3f(.72,.86,.96),v.color.xyz,.45)*beer;
    let glassy=mix(icy,reflected,fresnel);
    c=mix(c,glassy,clamp(transmit,0.0,1.0));
  } else if(u.up.w<0.22){
    let light=normalize(vec3f(-.35,1.0,.25));
    let halfV=normalize(light+view);
    let satin=pow(max(0.0,dot(n,halfV)),28.0)*(1.0-u.right.w*.4);
    let facing=abs(dot(n,view));
    c=c*(.62+.38*facing)+vec3f(.22,.2,.17)*satin;
  }
  if(u.up.w>0.5){
    let light=normalize(vec3f(-.45,1.0,.35));
    let gloss=pow(max(0.0,dot(n,normalize(light+view))),mix(56.0,14.0,u.right.w));
    c+=vec3f(.58,.66,.78)*gloss*.85;
  }
  let edge=pow(1.0-abs(dot(n,view)),3.0);
  let ground=smoothstep(0.18,0.0,v.world.y+1.25);
  c*=1.0-ground*0.28;
  return vec4f(tone(c+v.color.xyz*edge*.12),1);
}
struct Background { @builtin(position) position:vec4f,@location(0) uv:vec2f }
@vertex fn backgroundVertex(@builtin(vertex_index) i:u32)->Background {
  let uv=vec2f(f32((i<<1u)&2u),f32(i&2u));
  return Background(vec4f(uv*2.0-1.0,.99999,1),uv);
}
@fragment fn backgroundFragment(v:Background)->@location(0) vec4f {
  let xy=(v.uv*2.0-1.0)*vec2f(u.forward.w,1.0);
  let ray=normalize(u.forward.xyz+(u.right.xyz*xy.x+u.up.xyz*xy.y)*.4142);
  let c=studioBackdrop(u.eye.xyz,ray,-1.25);
  return vec4f(tone(c),1);
}
`;
