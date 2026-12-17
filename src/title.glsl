// The title scene is a live interpretation of the original MarbleMarcher icon.
float sponge(vec3 point) {
    vec3 p = point;
    for (int i = 0; i < 3; i++) {
        vec3 a = abs(p);
        float hi = max(a.x,a.y);
        float lo = min(a.x,a.y);
        p = 3.0 * vec3(max(hi,a.z), max(lo,min(hi,a.z)),min(lo,a.z));
        p = vec3(p.x-2.0,p.y-2.0,1.0-abs(p.z-1.0));
    }
    vec3 q = abs(p)-vec3(1.0);
    return max(q.x,max(q.y,q.z))/27.0;
}

float skyHash(vec2 p) {
    vec3 v = fract(vec3(p.x,p.y,p.x)*vec3(0.1031,0.1030,0.0973));
    vec3 w = v + vec3(dot(v,v.yzx+vec3(33.33)));
    return fract((w.x+w.y)*w.z);
}
float vapor(vec2 p) {
    vec2 i = floor(p);
    vec2 a = fract(p);
    vec2 f = a*a*(vec2(3.0)-2.0*a);
    return mix(mix(skyHash(i),skyHash(i+vec2(1.0,0.0)),f.x),
        mix(skyHash(i+vec2(0.0,1.0)),skyHash(i+vec2(1.0)),f.x),f.y);
}
vec3 sky(vec2 uv) {
    float h = clamp(uv.y,0.0,1.0);
    vec3 base = mix(vec3(0.77,0.93,1.0),vec3(0.055,0.35,0.77),h);
    vec2 x = uv*vec2(4.0,7.0)+vec2(u.screen.w*0.017,2.7);
    float cloud = vapor(x)*0.53+vapor(x*2.1)*0.27+vapor(x*4.5)*0.13+vapor(x*10.2)*0.07;
    float haze = smoothstep(0.47,0.74,cloud)*(1.0-smoothstep(0.18,0.76,h));
    float glow = max(0.0,1.0-1.55*length(uv-vec2(0.88,0.79)));
    return mix(base,vec3(0.995,1.0,1.0),haze*0.88)+vec3(0.38,0.36,0.24)*glow*glow;
}

// Slab intersection skips the empty sky before tracing each floating sponge.
vec3 island(vec3 origin, vec3 ray, vec3 background, vec3 ball) {
    vec3 inv = vec3(1.0)/(ray+vec3(0.0000001));
    vec3 nearP = -origin*inv-abs(inv);
    vec3 farP = -origin*inv+abs(inv);
    float t = max(max(nearP.x,nearP.y),nearP.z);
    float farT = min(min(farP.x,farP.y),farP.z);
    if (t>farT || farT<0.0) {return background;}
    float steps = 0.0;
    for (int i = 0; i<52; i++) {
        float d = sponge(origin+ray*t);
        if (d<0.00045) {break;}
        t+=d;
        steps+=1.0;
        if (t>farT+0.0001) {return background;}
    }
    vec3 p = origin+ray*t;
    vec2 k = vec2(0.0018,-0.0018);
    vec3 n = normalize(k.xyy*sponge(p+k.xyy)+k.yyx*sponge(p+k.yyx)+k.yxy*sponge(p+k.yxy)+k.xxx*sponge(p+k.xxx));
    float occlusion = clamp(0.96-0.046*steps,0.16,1.0);
    float sun = clamp(dot(n,normalize(vec3(-0.4,0.87,0.42))),0.0,1.0);
    vec3 color = mix(vec3(0.045,0.19,0.58),vec3(0.145,0.69,1.0),sun);
    color += vec3(0.3,0.25,0.1)*max(n.y,0.0);
    float shadow = 1.0-0.62*(1.0-smoothstep(0.08,0.51,length(p.xz-ball.xz-vec2(0.09,-0.11))));
    return color*occlusion*shadow+vec3(0.016,0.046,0.13);
}

vec3 titleScene(vec2 coord) {
    vec2 uv = coord/u.screen.xy;
    float t = u.screen.w;
    float aspect = u.screen.x/u.screen.y;
    float portrait = 1.0-smoothstep(0.64,1.14,aspect);
    vec2 center = mix(vec2(0.765,0.39),vec2(0.90,0.41),portrait);
    vec2 screen = (uv-center)*vec2(aspect,1.0);
    vec3 background = sky(uv);
    float a = 0.69+0.23*sin(t*0.23);
    float pitch = 0.43+0.045*sin(t*0.35);
    vec3 back = vec3(sin(a)*cos(pitch), sin(pitch),cos(a)*cos(pitch));
    vec3 side = vec3(cos(a),0.0,-sin(a));
    vec3 up = cross(back,side);
    float size = min(1.04,aspect*0.63+0.16);
    vec3 ro = back*5.8;
    vec3 rd = normalize((side*screen.x+up*screen.y)*0.67-back*size);
    if (screen.x < -0.34 || screen.y > 0.30) {
        vec3 farBall = vec3(99.0);
        vec3 r1 = normalize((side*(screen.x+0.46)+up*(screen.y-0.045-0.022*sin(t*0.39)))*4.8-back*size);
        background = mix(background,island(ro,r1,background,farBall),0.56);
        vec3 r2 = normalize((side*(screen.x-0.275)+up*(screen.y-0.425-0.012*sin(t*0.39)))*6.7-back*size);
        background = mix(background,island(ro,r2,background,farBall),0.62);
    }
    vec3 ball = vec3(0.12+0.08*sin(t*0.46),1.42,0.51);
    vec3 c = ro-ball;
    float b = dot(c,rd);
    float h = b*b-dot(c,c)+0.42*0.42;
    if (h > 0.0) {
        vec3 p = ro+rd*(-b-sqrt(h));
        vec3 n = normalize(p-ball);
        float v = max(0.0,-dot(n,rd));
        vec3 reflected = reflect(rd,n);
        vec3 bent = normalize(rd-0.55*n);
        vec3 viewThrough = island(p,bent,vec3(0.34,0.67,0.99),ball);
        vec3 env = mix(vec3(0.045,0.19,0.53),vec3(0.86,0.98,1.0),smoothstep(-0.42,0.2,reflected.y));
        vec3 glass = mix(viewThrough,env,0.48+0.50*pow(1.0-v,2.2));
        float highlight = max(0.0,dot(n,normalize(back+up*0.74-side*0.56)));
        float gleam = max(0.0,dot(n,normalize(back+side*0.75+up*0.15)));
        glass = glass*(0.6+0.45*v)+vec3(0.28,0.5,0.6)*pow(max(0.0,dot(n,normalize(back-up*1.2+side*0.22))),10.0);
        return glass+vec3(0.85,0.97,1.0)*(pow(highlight,100.0)+0.29*pow(highlight,8.0)+0.76*pow(gleam,240.0)+0.9*pow(1.0-v,4.0));
    }
    return island(ro,rd,background,ball);
}
