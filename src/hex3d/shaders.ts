// Hex Cica árnyalói (WebGL2). A bunda „héjas" szőr: a bőr több rétegben, egyre kijjebb rajzolódik, a rétegeket szálmintázat lyukasztja át.
export const MAX_BONES = 59

const SKIN = `
layout(location=0) in vec3 aP;
layout(location=1) in vec2 aLM;
layout(location=2) in vec3 aN;
layout(location=3) in vec3 aF;
layout(location=4) in vec4 aC;
layout(location=5) in uvec4 aB;
layout(location=6) in vec4 aW;
uniform vec4 uB[${MAX_BONES * 3}];
uniform mat4 uVP;
uniform vec4 uKp;
vec4 r0, r1, r2;
void skin(){
  ivec4 b = ivec4(aB) * 3;
  r0 = uB[b.x]*aW.x + uB[b.y]*aW.y + uB[b.z]*aW.z + uB[b.w]*aW.w;
  r1 = uB[b.x+1]*aW.x + uB[b.y+1]*aW.y + uB[b.z+1]*aW.z + uB[b.w+1]*aW.w;
  r2 = uB[b.x+2]*aW.x + uB[b.y+2]*aW.y + uB[b.z+2]*aW.z + uB[b.w+2]*aW.w;
}
vec3 pnt(vec3 p){ vec4 q = vec4(p,1.); return vec3(dot(r0,q), dot(r1,q), dot(r2,q)); }
vec3 dir(vec3 d){ return vec3(dot(r0.xyz,d), dot(r1.xyz,d), dot(r2.xyz,d)); }
`

const LIGHT = `
const vec3 L1 = normalize(vec3(-.48,.72,.62));
const vec3 SKY = vec3(.76,.80,.94);
const vec3 GND = vec3(.42,.41,.57);
const vec3 KEY = vec3(.72,.67,.60);
vec3 toLin(vec3 c){ return c*c*(.35+.65*c); }
vec3 toS(vec3 c){ return sqrt(clamp(c,0.,1.)); }
uniform vec3 uEye;
uniform vec4 uRimL;
uniform vec4 uRimR;
uniform float uEdge;
vec3 rim(vec3 N, vec3 V, float p){
  float f = pow(1.-clamp(dot(N,V),0.,1.), p);
  return (uRimL.rgb*max(dot(N,normalize(vec3(-.85,.30,-.30))),0.)*uRimL.a + uRimR.rgb*max(dot(N,normalize(vec3(.85,.30,-.30))),0.)*uRimR.a)*f;
}
`

export const FUR_VS = `#version 300 es
precision highp float;
precision highp int;
${SKIN}
uniform float uSh;
uniform vec4 uPet;
uniform vec4 uPetV;
uniform vec3 uSway;
uniform float uFluff;
out vec3 vP; out vec3 vN; out vec3 vT; out vec3 vR; out vec4 vC; out vec2 vH;
void main(){
  skin();
  vec3 rest = aP*uKp.w + uKp.xyz;
  vec3 p = pnt(rest), n = normalize(dir(aN)), c = dir(aF);
  float h = float(gl_InstanceID)/uSh;
  float L = aLM.x*.2*uFluff;
  float al = min(length(aF),1.1);
  vec3 d = p - uPet.xyz;
  float g = exp(-dot(d,d)/(uPet.w*uPet.w))*uPetV.w;
  vec3 s = n*(h*(1.-.42*al*h)*(1.-.60*g)) + c*(.30*h+.62*h*h) + (uPetV.xyz*g*1.2 + uSway)*(h*h);
  vT = n*(1.-.84*al*h) + c*(.30+1.24*h);
  p += s*L;
  vP = p; vN = n; vR = rest; vC = aC; vH = vec2(h, L);
  gl_Position = uVP*vec4(p,1.);
}`

export const FUR_FS = `#version 300 es
precision highp float;
precision highp sampler3D;
in vec3 vP; in vec3 vN; in vec3 vT; in vec3 vR; in vec4 vC; in vec2 vH;
uniform sampler3D uNoise;
uniform float uFreq;
uniform float uRoot;
out vec4 o;
${LIGHT}
void main(){
  float h = vH.x, a = 1., sh = 1.;
  if (h > 0.) {
    if (vH.y < .0045) discard;
    vec2 s = texture(uNoise, vR*uFreq).rg;
    float w = clamp(fwidth(s.r)*.8, .035, .45);
    a = smoothstep(h-w, h+w*.45, s.r);
    if (a < .05) discard;
    sh = .93 + .12*s.g;
  }
  vec3 N = normalize(vN), V = normalize(uEye-vP), T = normalize(vT);
  float fur = smoothstep(.004,.05,vH.y);
  float nl = dot(N,L1), dif = clamp((nl+.42)/1.42,0.,1.);
  float tl = dot(T,L1);
  dif = mix(dif, dif*sqrt(max(0.,1.-tl*tl))*1.18, .35*fur);
  float ao = vC.a*mix(1., mix(uRoot,1.,pow(h,.75)), fur);
  vec3 alb = toLin(vC.rgb)*sh;
  vec3 col = alb*(mix(GND,SKY,N.y*.5+.5)*ao + KEY*dif*(.35+.65*ao));
  float f = 1.-clamp(dot(N,V),0.,1.);
  col *= 1.-uEdge*pow(f,2.2);
  col += rim(N,V,2.2)*(.35+.65*h)*mix(.5,1.,fur);
  o = vec4(toS(col)*a, a);
}`

export const HARD_VS = `#version 300 es
precision highp float;
precision highp int;
${SKIN}
uniform vec3 uEyeC;
uniform vec2 uShut;
uniform vec2 uSmile;
out vec3 vP; out vec3 vN; out vec3 vF; out vec4 vC; out vec3 vR; flat out int vM;
void main(){
  skin();
  vec3 rest = aP*uKp.w + uKp.xyz;
  int m = int(aLM.y*255.+.5);
  vec3 q = rest;
  if (m >= 17) {   // csukódó szem: a keret becsúszik a szemhéj alá, a szempillavonal megvastagszik
    float s = rest.x > 0. ? uShut.x : uShut.y, v = rest.x > 0. ? uSmile.x : uSmile.y;
    if (m == 17) { vec3 c = vec3(sign(rest.x)*uEyeC.x, uEyeC.yz); q = c + (rest-c)*(1.-.17*s); }
    else q += aN*(m == 18 ? mix(.012*s,-.024,smoothstep(0.,.3,v)) : .013*v);
    m = 1;
  }
  vec3 p = pnt(q);
  vP = p; vN = dir(aN); vF = aF; vC = aC; vR = rest; vM = m;
  gl_Position = uVP*vec4(p,1.);
}`

export const HARD_FS = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler3D;
in vec3 vP; in vec3 vN; in vec3 vF; in vec4 vC; in vec3 vR; flat in int vM;
uniform sampler3D uNoise;
uniform float uPup;
uniform float uGlow;
uniform vec3 uRight;
uniform vec3 uUp;
out vec4 o;
${LIGHT}
// x: csillogás ereje, y: élessége, z: saját fény, w: környezeti tükrözés
const vec4 M[17] = vec4[17](
  vec4(.05,12.,0.,.0), vec4(.35,40.,0.,.10), vec4(.55,36.,.05,.10), vec4(.22,18.,.06,.04), vec4(.6,60.,0.,.15),
  vec4(1.2,46.,.05,1.), vec4(.9,90.,0.,.08), vec4(.0,1.,1.,.0), vec4(.30,24.,.18,.06), vec4(.05,10.,.12,.0),
  vec4(.45,30.,.12,.05), vec4(1.,1.,1.,1.), vec4(1.,1.,1.,1.), vec4(.45,40.,.05,.12), vec4(.05,10.,.05,.0),
  vec4(1.,50.,.0,.8), vec4(.04,8.,.04,.0));
vec3 eye(vec3 q, vec3 N, vec3 V, bool green){
  vec3 A = green ? vec3(.80,1.,.76) : vec3(.68,.98,1.);
  vec3 B = green ? vec3(.12,.96,.38) : vec3(.0,.80,1.);
  vec3 D = green ? vec3(.01,.44,.18) : vec3(.0,.34,.74);
  vec2 u = q.xy; float r = length(u), th = atan(u.y,u.x);
  float n = texture(uNoise, vec3(cos(th)*.9, sin(th)*.9, r*.16)+.5).r + .5*texture(uNoise, vec3(cos(th)*1.7, sin(th)*1.7, r*.2)).r;
  float rr = r + (n-.75)*.13;
  float pr = .36*uPup;
  float k = clamp((rr-pr)/max(.84-pr,.05),0.,1.);
  vec3 c = mix(A, B, smoothstep(.10,.38,k));
  c = mix(D, c, smoothstep(-.06,.13,k));
  c = mix(c, D, smoothstep(.62,.95,k));
  c += A*.30*smoothstep(.1,-.65,u.y)*(1.-smoothstep(.55,.9,k));
  c = mix(vec3(.012,.018,.045), c, smoothstep(pr-.018,pr+.018,r));
  c *= mix(.55,1.,smoothstep(.62,.05,u.y));
  c *= mix(.45,1.,smoothstep(1.0,.72,r));
  vec2 nv = vec2(dot(N,uRight), dot(N,uUp));
  float h1 = smoothstep(.185,.140,length((nv-vec2(-.235,.285))*vec2(1.,1.08)));
  float h2 = smoothstep(.085,.055,length(nv-vec2(.215,-.205)));
  float env = pow(clamp(1.-dot(N,V),0.,1.),3.)*.35;
  c += vec3(.55,.7,1.)*env;
  return mix(c, vec3(1.), max(h1, h2*.9));
}
void main(){
  vec3 N = normalize(vN), V = normalize(uEye-vP);
  if (dot(N,V) < 0.) N = -N;
  if (vM == 11 || vM == 12) { o = vec4(eye(vF, N, V, vM == 11), 1.); return; }
  vec4 m = M[vM];
  vec3 alb = toLin(vC.rgb);
  if (vM == 16) {                                   // gombolyag: keresztbe tekert fonalszálak
    vec3 q = normalize(vF);
    float a1 = q.y*46. + q.x*9., a2 = (q.x*.8+q.z*.6)*46. + q.y*8., a3 = (q.z*.8-q.x*.5+q.y*.35)*46.;
    float s1 = smoothstep(-.15,.5,sin(q.x*5.+q.z*4.)), s2 = smoothstep(-.1,.5,sin(q.y*6.-q.x*3.+1.));
    float st = mix(mix(sin(a1), sin(a2), s1), sin(a3), s2*.8);
    alb = mix(vec3(.50,.05,.30), vec3(1.,.36,.72), smoothstep(-.9,.7,st));
    N = normalize(N + .25*st*vec3(.4,.6,.2));
  }
  if (vM == 7) {
    vec3 g = vC.rgb*(.95+.22*uGlow);
    o = vec4(min(mix(g, vec3(1.), .10+.22*uGlow*max(dot(N,V),0.)),1.),1.); return;
  }
  float nl = dot(N,L1), dif = clamp((nl+.25)/1.25,0.,1.);
  vec3 H = normalize(L1+V), R = reflect(-V,N);
  float sp = pow(max(dot(N,H),0.),m.y)*m.x;
  vec3 amb = mix(GND,SKY,N.y*.5+.5);
  vec3 col;
  if (vM == 5 || vM == 15) {                        // fém: egyszerű, sávos „stúdió" tükröződés
    float e = .16 + .55*smoothstep(-.25,.55,R.y) + .55*smoothstep(.15,.30,R.y)*smoothstep(.62,.45,R.y) + .25*smoothstep(-.2,-.8,R.y);
    vec3 tint = vM == 5 ? vec3(1.,.66,.20) : vec3(.86,.90,1.);
    col = tint*tint*e*1.35 + vec3(1.,.92,.75)*sp;
  } else {
    float ao = vC.a;
    col = alb*(amb*ao + KEY*dif*(.4+.6*ao) + m.z) + vec3(sp)*.75 + m.w*mix(vec3(.05,.06,.12),vec3(.75,.82,1.),smoothstep(-.1,.8,R.y))*(.25+.75*pow(1.-max(dot(N,V),0.),3.));
  }
  col += rim(N,V,2.6)*.55*(vM == 9 ? 0. : 1.);
  o = vec4(toS(col),1.);
}`

/** Lapkák: szív, csillag, hangjegy, Z, folt (árnyék, fény), gyűrű, száraztáp – SDF-ekkel, textúra nélkül. */
export const SPRITE_VS = `#version 300 es
precision highp float;
layout(location=0) in vec2 aQ;
layout(location=1) in vec4 aPos;
layout(location=2) in vec4 aCol;
layout(location=3) in vec4 aSh;
uniform mat4 uVP; uniform vec3 uRight; uniform vec3 uUp;
out vec2 vQ; out vec4 vC; flat out int vS;
void main(){
  float c = cos(aSh.y), s = sin(aSh.y);
  vec2 q = vec2(aQ.x*c-aQ.y*s, aQ.x*s+aQ.y*c)*aPos.w;
  vec3 p = aPos.xyz + (aSh.z > .5 ? vec3(q.x*aSh.w,0.,-q.y) : uRight*q.x*aSh.w + uUp*q.y);
  vQ = aQ*1.15; vC = aCol; vS = int(aSh.x+.5);
  gl_Position = uVP*vec4(p,1.);
}`

export const SPRITE_FS = `#version 300 es
precision highp float;
precision highp int;
in vec2 vQ; in vec4 vC; flat in int vS;
out vec4 o;
float box(vec2 p, vec2 b){ vec2 d = abs(p)-b; return length(max(d,0.))+min(max(d.x,d.y),0.); }
float seg(vec2 p, vec2 a, vec2 b){ vec2 q=p-a,e=b-a; return length(q-e*clamp(dot(q,e)/dot(e,e),0.,1.)); }
float heart(vec2 p){ p.x=abs(p.x); p=p*.62+vec2(0.,.52); if(p.y+p.x>1.) return sqrt(dot(p-vec2(.25,.75),p-vec2(.25,.75)))-.3535534; vec2 q=p-vec2(0.,1.); float m=max(p.x+p.y,0.)*.5; return sqrt(min(dot(q,q),dot(p-m,p-m)))*sign(p.x-p.y); }
void main(){
  vec2 p = vQ; float d = 1., a;
  if (vS == 4) { a = exp(-dot(p,p)*3.4)-.034; a = max(a,0.)*vC.a; o = vec4(vC.rgb*a, a); return; }
  if (vS == 6) { float r = length(p); a = clamp(1.4*exp(-r*r*9.) + smoothstep(.34,.24,r), 0., 1.)*vC.a; o = vec4(mix(vC.rgb, vec3(1.), smoothstep(.26,.05,r))*a, a*.95); return; }
  if (vS == 8) {   // száraztáp-szem: domború korongocska
    d = length(p*vec2(1.,1.1))-.88; float w = fwidth(d)*1.1+.001; a = smoothstep(w,-w,d)*vC.a;
    if (a < .01) discard;
    vec3 c = vC.rgb*(1.1-.62*smoothstep(.25,1.,length(p-vec2(-.2,.24)))) + .15*smoothstep(.45,.0,length(p-vec2(-.28,.34)));
    o = vec4(c*a, a); return;
  }
  if (vS == 0) d = heart(p)*1.4;
  else if (vS == 1) { vec2 q = abs(p); d = (pow(q.x,.62)+pow(q.y,.62)-1.)*.62; }
  else if (vS == 2) { d = length((p-vec2(-.28,-.52))*vec2(.82,1.))-.27; d = min(d, seg(p,vec2(-.06,-.5),vec2(-.06,.72))-.085); d = min(d, seg(p,vec2(-.06,.70),vec2(.46,.46))-.12); }
  else if (vS == 3) { d = min(min(seg(p,vec2(-.5,.55),vec2(.5,.55)), seg(p,vec2(.5,.55),vec2(-.5,-.55))), seg(p,vec2(-.5,-.55),vec2(.5,-.55)))-.15; }
  else if (vS == 5) { d = abs(length(p)-.78)-.09; }
  else if (vS == 7) d = length(p)-.92;
  float w = fwidth(d)*1.1+.001;
  a = smoothstep(w,-w,d)*vC.a;
  if (a < .01) discard;
  o = vec4(vC.rgb*a, a);
}`
