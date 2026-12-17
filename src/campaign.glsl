// Browser port of Marble Marcher assets/frag.glsl, Copyright (C) 2018 CodeParade.
// GPL-2.0-or-later. See public/marble/COPYING.txt.
// Float parameters are supplied by Rust to keep collision and rendering in sync.
vec3 foldPoint(vec3 point) {
    vec3 p = abs(point);
    vec4 r = u.rotation;
    float x = r.y*p.x + r.x*p.y;
    float y = r.y*p.y - r.x*p.x;
    float z = p.z;
    // Menger fold: sort descending with three min/max pairs. Avoid the
    // dependency chain of subtracting and adding each negative difference.
    float hi = max(x,y);
    float lo = min(x,y);
    float mid = min(hi,z);
    x = max(hi,z);
    y = max(lo,mid);
    z = min(lo,mid);
    return vec3(x, r.w*y + r.z*z, r.w*z - r.z*y) * u.shiftScale.w + u.shiftScale.xyz;
}

float boxDistance(vec3 p, vec3 halfSize) {
    vec3 a = abs(p) - halfSize;
    return min(max(max(a.x, a.y), a.z), 0.0) + length(max(a, vec3(0.0)));
}

vec2 flagDistance(vec3 point) {
    float r = u.ball.w;
    // On planets the flag extends downwards from the south pole.
    vec3 p = (point - u.goal.xyz) * u.goal.w;
    float cloth = boxDistance(p - vec3(1.5, 4.0, 0.0)*r, vec3(1.5, 0.8, 0.08)*r);
    float pole = length(vec3(p.x, p.y-clamp(p.y, 0.0, 4.8*r), p.z)) - 0.18*r;
    return vec2(cloth, pole);
}

float field(vec3 point) {
    vec3 p = point;
    for (int i = 0; i < 16; i++) {
        p = foldPoint(p);
    }
    float d = boxDistance(p, vec3(6.0)) * u.pigment.w;
    vec2 flag = flagDistance(point);
    return min(min(d, length(point-u.ball.xyz)-u.ball.w), min(flag.x,flag.y));
}

// Alpha identifies the glass surface.
vec4 material(vec3 point) {
    vec3 p = point;
    vec3 orbit = vec3(0.0);
    for (int i = 0; i < 16; i++) {
        p = foldPoint(p);
        orbit = max(orbit, p*u.pigment.xyz);
    }
    float d = boxDistance(p, vec3(6.0)) * u.pigment.w;
    vec2 flag = flagDistance(point);
    if (min(flag.x,flag.y) < d) {
        d = min(flag.x,flag.y);
        orbit = vec3(0.9, 0.9, 0.1);
        if (flag.x < flag.y) { orbit = vec3(1.0, 0.2, 0.1); }
    }
    if (length(point-u.ball.xyz)-u.ball.w < d) { return vec4(0.0,0.0,0.0,1.0); }
    return vec4(min(orbit, vec3(1.0)), 0.0);
}

vec3 normalAt(vec3 p, float dx) {
    vec2 k = vec2(1.0,-1.0);
    return normalize(k.xyy*field(p + k.xyy*dx) + k.yyx*field(p + k.yyx*dx)
        + k.yxy*field(p + k.yxy*dx) + k.xxx*field(p + k.xxx*dx));
}

// Returns surface distance, step count and travelled distance.
vec3 march(vec3 origin, vec3 ray, int limit) {
    float d = field(origin);
    if (d < 0.0) {
        vec3 v = u.ball.xyz - u.eye.xyz;
        // The ball is hidden while the terrain changes between levels.
        if (u.ball.x >= 999.0) { v = 20.0*u.ball.w*normalize(u.aim.xyz-u.eye.xyz); }
        d = dot(v,v) / max(dot(v,ray),0.000001) - u.ball.w;
    }
    float s = 0.0;
    float t = 0.0;
    float px = u.detail.w / max(u.screen.x, 900.0);
    // Rust supplies a conservative bound for this level, including animation.
    float ceiling = max(u.cameraUp.w, u.ball.y+u.ball.w);
    for (int i = 0; i < limit; i++) {
        float eps = max(px*t, 0.00001);
        if (d < eps) {
            s += d / eps;
            break;
        }
        if (t > 30.0) { break; }
        t += d;
        vec3 samplePoint = origin+ray*t;
        if (ray.y > 0.0 && samplePoint.y > ceiling + 0.12*t) {
            return vec3(1.0,s,t);
        }
        d = field(samplePoint);
        s += 1.0;
    }
    return vec3(d,s,t);
}

// Project just the marble along the light ray. Soften its outline with
// distance, without tracing a second ray through the terrain.
float ballShadow(vec3 p, vec3 light) {
    vec3 delta = (u.ball.xyz-p)/u.ball.w;
    float t = max(dot(delta,light),0.0);
    float edge = min(0.9,0.09*t);
    float radius = length(delta-t*light);
    return smoothstep(0.95-edge,1.05+edge,radius);
}

// The diffuse term is clamped to 0.3 and the running minimum can only
// decrease. Below that floor only a nonzero highlight still needs the ray.
float softShadow(vec3 start, vec3 light, float shine) {
    float cutoff = 0.0;
    if (shine == 0.0) { cutoff = 0.3; }
    float t = 0.0;
    float k = 1.0;
    float px = u.detail.w / max(u.screen.x,900.0);
    float ceiling = max(u.cameraUp.w,u.ball.y+u.ball.w);
    // Solve start.y + light.y*t > ceiling + 0.12*t once. The fixed sun
    // points up (light.y = 0.8). Keep going until min(t,1) saturates.
    float maxT = clamp((ceiling-start.y)/(light.y-0.12),1.0,30.0);
    for (int i = 0; i < int(u.detail.z); i++) {
        float d = field(start+light*t);
        if (d < max(px*t,0.00001)) { break; }
        t += d;
        k = min(k,10.0*d/t);
        if (t > maxT || k <= cutoff) { break; }
    }
    return k * min(t,1.0);
}

vec4 lighting(vec3 p, vec3 ray, vec3 hit, float vignette) {
    vec3 light = vec3(-0.36, 0.8, 0.48);
    vec3 sun = vec3(1.0,0.95,0.8);
    float eps = max(hit.z / max(u.screen.x, 900.0) * u.detail.w, 0.00001);
    if (hit.x >= eps) {
        float spec = min(exp((dot(ray,light)-0.996)*500.0),1.0);
        return vec4(vec3(0.6,0.8,1.0)*vignette + sun*spec, 0.0);
    }
    vec3 n = normalAt(p, eps*0.5);
    vec3 surface = p - n*hit.x;
    vec4 base = material(surface);
    float shine = pow(max(dot(reflect(ray,n),light),0.0),40.0);
    float k = 1.0;
    if (u.detail.z == 0.0) {
        // Steeper diffuse falloff keeps ridges readable without terrain shadows.
        k = ballShadow(surface,light) * clamp(0.42+0.74*dot(n,light),0.0,1.0);
    } else {
        k = softShadow(surface+n*0.001,light,shine);
    }
    float specular = shine*k*0.25;
    k = max(0.3, min(k, 0.35*(dot(n,light)-1.0)+1.0));
    float ambient = 0.7*(1.0 - 1.0/(1.0+hit.y*0.008));
    return vec4(sun*(vec3(specular)+base.xyz*k)+vec3(ambient),base.w);
}

vec3 secondary(vec3 origin, vec3 ray) {
    vec3 hit = march(origin, ray, int(abs(u.detail.y)));
    return lighting(origin+ray*hit.z, ray, hit, 0.8).xyz;
}

vec3 shade(vec2 coord) {
    if (u.screen.z == 1.0) { return titleScene(coord); }
    vec2 uv = (2.0*coord - u.screen.xy) / u.screen.y;
    vec3 dir = normalize(u.aim.xyz-u.eye.xyz);
    vec3 right = normalize(cross(dir,u.cameraUp.xyz));
    vec3 up = cross(right,dir);
    vec3 ray = normalize(dir*1.73205080757 + right*uv.x + up*uv.y);
    float vignette = 1.0 - 0.5*length(coord/u.screen.xy - vec2(0.5));
    vec3 hit = march(u.eye.xyz,ray,int(u.detail.x));
    vec3 p = u.eye.xyz+ray*hit.z;
    vec4 col = lighting(p,ray,hit,vignette);
    if (col.w > 0.5) {
        // The low tier uses the sphere's analytic normal for the entry point.
        vec3 entry = u.ball.xyz + normalize(p-u.ball.xyz)*u.ball.w;
        if (u.detail.y > 0.0) {
            float eps = max(hit.z * u.detail.w / max(u.screen.x,900.0),0.00001);
            entry = p - normalAt(p,eps*0.5)*hit.x;
        }
        vec3 n = normalize(u.ball.xyz-entry);
        float cosine = dot(ray,n);
        vec3 q = (ray-cosine*n)/1.5 + sqrt(1.0-(1.0-cosine*cosine)/2.25)*n;
        vec3 exitPoint = entry + (dot(q,n)*2.0*u.ball.w)*q;
        vec3 outside = normalize(exitPoint-u.ball.xyz);
        vec3 refr = secondary(exitPoint+outside*0.0001, (dot(q,ray)*2.0)*q-ray);
        if (u.detail.y < 0.0) {
            // Keep the view through the marble. Approximate just the reflected
            // hemisphere, with a stronger reflection at grazing angles.
            vec3 r = reflect(ray,n);
            float rim = pow(1.0-clamp(cosine,0.0,1.0),3.0);
            vec3 sky = mix(vec3(0.08,0.16,0.25),vec3(0.86,0.96,1.0),smoothstep(-0.25,0.65,r.y));
            float glint = pow(max(dot(r,vec3(-0.36,0.8,0.48)),0.0),64.0);
            return mix(refr,sky,0.27+0.65*rim)+vec3(0.88*glint+0.22*rim);
        }
        vec3 refl = secondary(entry-n*0.0001, reflect(ray,n));
        return col.xyz + refr*0.6 + refl*0.4;
    }
    return col.xyz;
}
