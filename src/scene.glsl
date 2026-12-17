// Common fragment code. +Y is up.
float hash2(vec2 xy) {
    vec3 n = fract(vec3(xy.xyx) * vec3(0.1031, 0.1030, 0.0973));
    n += vec3(dot(n, n.yzx + vec3(33.33)));
    return fract((n.x + n.y) * n.z);
}

float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (vec2(3.0) - 2.0 * f);
    return mix(mix(hash2(i), hash2(i + vec2(1.0, 0.0)), f.x),
               mix(hash2(i + vec2(0.0, 1.0)), hash2(i + vec2(1.0)), f.x), f.y);
}

vec3 sunDir() {
    if (u.course.w > 0.5) {
        return normalize(vec3(-min(0.39, u.screen.x / u.screen.y * 0.34), 0.102, -1.0));
    }
    return normalize(vec3(-0.713, 0.108, -0.693));
}

vec3 sky(vec3 d) {
    vec3 sun = sunDir();
    float r = length(d - sun);
    float h = max(0.0, d.y);
    vec3 c = mix(vec3(1.0, 0.69, 0.65), vec3(0.54, 0.49, 0.87), smoothstep(0.0, 0.26, h));
    c = mix(c, vec3(0.115, 0.11, 0.34), smoothstep(0.16, 0.61, h));
    float streak = noise(d.xy * vec2(7.0, 120.0)) * noise(d.xy * vec2(3.0, 21.0));
    c += vec3(0.15, 0.095, 0.07) * streak * (1.0 - smoothstep(0.08, 0.34, h));
    vec2 star = d.xy * 270.0;
    float speck = max(0.0, 1.0 - 4.0 * length(fract(star) - vec2(0.5)));
    c += vec3(smoothstep(0.993, 1.0, hash2(floor(star))) * speck * smoothstep(0.05, 0.3, h));
    c += vec3(0.43, 0.17, 0.04) * exp(-4.4 * r);
    c += vec3(0.38, 0.43, 0.21) * exp(-19.0 * r);
    c = mix(vec3(1.0, 1.0, 0.89), c, smoothstep(0.053, 0.055, r));
    // Distant ridgelines beyond the traced portion of the archipelago.
    float az = d.x + 0.41 * d.z;
    for (int i = 0; i < 3; i++) {
        float k = float(i);
        float x = 11.0 * az + k * 31.7;
        float ridge = noise(vec2(x, 1.5)) * 0.075 + noise(vec2(x * 4.1, 5.2)) * 0.021
                    + noise(vec2(x * 16.3, 0.9)) * 0.008 - k * 0.038 - 0.02;
        vec3 rock = mix(vec3(0.81, 0.52, 0.7), vec3(0.39, 0.31, 0.67), k * 0.39);
        rock += vec3(0.24, 0.095, 0.015) * exp(-3.3 * r);
        c = mix(rock, c, smoothstep(ridge - 0.001, ridge + 0.001, d.y));
    }
    return c;
}

float max3(vec3 p) {
    return max(p.x, max(p.y, p.z));
}

// Each corner carries a smaller copy of the cube. Folding all octants
// onto one bounds the work by depth, independent of the number of copies.
float islands(vec3 pos, int depth) {
    vec2 cell = floor(pos.xz * 0.2 + vec2(0.5));
    vec2 uv = pos.xz - cell * 5.0;
    float height = hash2(cell + vec2(3.0, 4.0)) * 6.9 - 5.4;
    if (cell.y >= 1.0 && abs(cell.x) < 2.0) { height = -4.4; }
    if (cell.x == 0.0 && cell.y == 0.0) { height = -1.55; }
    if (cell.x == 1.0 && cell.y == 0.0) { height = -2.18; }
    if (cell.x == 1.0 && cell.y == -1.0) { height = 1.4; }
    if (cell.x == -1.0 && cell.y == 0.0) { height = 0.1; }
    vec3 q = vec3(uv.x, pos.y - height + 1.48, uv.y);
    vec3 p = abs(q) - vec3(1.48);
    float dist = max3(p);
    float size = 1.48;
    for (int j = 0; j < 5; j++) {
        if (j >= depth) { break; }
        size *= 0.335;
        p = abs(p) - vec3(size);
        dist = min(dist, max3(p));
    }
    dist = min(dist, max(max(abs(uv.x), abs(uv.y)) - 1.26, q.y));
    // Limit the step by the nearest possible surface in a neighbouring cell.
    float bound = max(pos.y - 2.25, 2.775 - max(abs(uv.x), abs(uv.y)));
    return min(dist, bound);
}

// Signed distance, lateral distance to the rim and index of nearest span.
vec3 bridge(vec3 p) {
    vec3 best = vec3(100.0);
    for (int i = 0; i < 5; i++) {
        vec2 a = u.spans[i].xy;
        vec2 v = u.spans[i].zw - a;
        vec2 r = p.xz - a;
        float side = length(r - v * clamp(dot(v, r) / dot(v, v), 0.0, 1.0)) - u.course.x;
        float slab = abs(p.y + float(i / 2) * u.course.y + 0.55) - 0.55;
        float d = max(slab, side);
        if (d < best.x || (d == best.x && side < best.y)) { best = vec3(d, side, float(i)); }
    }
    return best;
}

float bumper(vec3 p) {
    float dist = 100.0;
    for (int i = 0; i < 4; i++) {
        float h = u.reefs[i].w;
        vec3 q = abs(p - u.reefs[i].xyz) - vec3(h);
        if (max3(q) - 0.51 * h > dist) { continue; }
        dist = min(dist, max3(q));
        for (int j = 0; j < 3; j++) {
            h *= 0.335;
            q = abs(q) - vec3(h);
            dist = min(dist, max3(q));
        }
    }
    return dist;
}

vec3 atGoal(vec3 p) {
    return p - vec3(u.spans[4].z, -2.0 * u.course.y, u.spans[4].w);
}

float flag(vec3 p) {
    vec3 q = atGoal(p);
    float pole = max(length(q.xz) - 0.053, abs(q.y - 1.62) - 1.62);
    float cloth = max3(abs(q - vec3(0.73, 2.71, 0.0)) - vec3(0.73, 0.48, 0.055));
    return min(pole, cloth);
}

float field(vec3 p, int depth) {
    if (u.course.w < 0.5) { return islands(p, depth); }
    float bg = p.y + 4.0;
    if (bg < 0.3) { bg = islands(p + vec3(0.0, 6.25, 0.0), depth); }
    float road = min(bridge(p).x, flag(p));
    return min(bg, min(road, bumper(p)));
}

vec3 surface(vec3 p, vec3 n, float px) {
    vec3 info = bridge(p);
    vec3 goal = atGoal(p);
    if (flag(p) < info.x) {
        if (goal.x < 0.09) { return vec3(1.0, 0.94, 0.81); }
        float check = fract(0.5 * (floor(goal.x * 4.0) + floor(goal.y * 4.0)));
        return mix(vec3(1.0, 0.22, 0.12), vec3(1.0, 0.98, 0.87), check * 2.0);
    }
    if (n.y < 0.6) {
        float line = abs(fract((p.y + 0.18) / u.course.y + 0.5) - 0.5);
        return mix(vec3(0.18, 0.13, 0.36) + n.z * vec3(0.12), vec3(0.66, 0.56, 1.0), 1.0 - smoothstep(0.02, 0.08, line));
    }
    int i = int(info.z);
    vec2 v = normalize(u.spans[i].zw - u.spans[i].xy);
    vec2 r = p.xz - u.spans[i].xy;
    float along = dot(r, v);
    float across = abs(dot(r, vec2(v.y, -v.x)));
    vec2 grid = abs(fract(p.xz + vec2(0.5)) - vec2(0.5));
    float seam = 1.0 - smoothstep(0.0, max(0.018, px), min(grid.x, grid.y));
    vec3 stone = mix(vec3(0.46, 0.40, 0.74), vec3(0.72, 0.62, 0.95), noise(p.xz * 0.48)) - vec3(0.055 * seam);
    float edge = 1.0 - smoothstep(0.022, 0.04 + px, abs(info.y + 0.12));
    float arrowPos = 3.8;
    if (i == 0) { arrowPos = 5.1; }
    float mark = abs(abs(along - arrowPos + across * 0.6) - 0.23);
    float arrow = (1.0 - smoothstep(0.064, 0.09 + px, mark)) * (1.0 - smoothstep(0.46, 0.49, across));
    float ring = 1.0 - smoothstep(0.048, 0.08 + px, abs(length(goal.xz) - u.course.z));
    stone += vec3(0.08, 0.16, 0.17) * exp(-4.0 * abs(info.y + 0.12));
    stone = mix(stone, vec3(0.61, 1.0, 0.99), max(edge, arrow));
    return mix(stone, vec3(1.0, 0.82, 0.3), ring);
}

vec2 trace(vec3 ro, vec3 rd, int limit, int depth, float epsilon, float stopAt) {
    float t = 0.0;
    float ao = 0.0;
    for (int i = 0; i < 120; i++) {
        if (i >= limit || t > stopAt) { break; }
        vec3 p = ro + rd * t;
        if (p.y > 2.26 && rd.y > 0.0) { break; }
        float dist = field(p, depth);
        if (dist < max(0.0007, t * epsilon)) { return vec2(t, ao); }
        t += dist;
        ao += 1.0;
    }
    return vec2(-1.0, ao);
}

vec3 normalAt(vec3 p, int depth, float px) {
    vec2 e = vec2(1.0, -1.0) * max(0.001, px);
    return normalize(e.xyy * field(p + e.xyy, depth) + e.yyx * field(p + e.yyx, depth)
                   + e.yxy * field(p + e.yxy, depth) + e.xxx * field(p + e.xxx, depth));
}

vec3 world(vec3 ro, vec3 rd, vec2 hit, int depth, float epsilon) {
    if (hit.x < 0.0) { return sky(rd); }
    vec3 p = ro + hit.x * rd;
    vec3 n = normalAt(p, depth, hit.x * epsilon * 1.6);
    float occlusion = 0.85;
    if (depth > 2) {
        occlusion = clamp((field(p + n * 0.23, depth) + field(p + n * 0.64, depth)) * 1.05, 0.0, 1.0);
    }
    vec3 light = normalize(vec3(-0.96, 0.43, 0.22));
    float facing = max(0.0, dot(n, light));
    vec3 c = mix(vec3(0.055, 0.038, 0.19), vec3(0.39, 0.32, 0.75), n.z * 0.27 + n.y * 0.58 + 0.25);
    c += vec3(0.13, 0.14, 0.24) * max(0.0, n.y);
    c += vec3(1.0, 0.40, 0.16) * facing;
    float lip = max(0.0, field(p + vec3(0.0, 0.045, 0.0), depth) - 0.012 - hit.x * epsilon);
    c += vec3(1.0, 0.45, 0.17) * lip * 22.0 * (1.0 - abs(n.y)) * (0.25 + facing);
    c *= (0.46 + 0.59 * occlusion) * (1.0 - 0.004 * min(hit.y, 65.0));
    if (u.course.w > 0.5 && p.y > -3.0 && bumper(p) > min(bridge(p).x, flag(p))) {
        c = surface(p, n, epsilon * hit.x) * (0.63 + 0.4 * occlusion);
    }
    vec2 shadow = (p.xz - u.ball.xz) / u.ball.w;
    c *= 1.0 - 0.79 * exp(-1.15 * dot(shadow, shadow));
    float fogRate = mix(0.076, 0.023, u.course.w);
    if (u.course.w > 0.5 && p.y < -3.0) { fogRate = 0.073; }
    float haze = 1.0 - exp(-fogRate * max(0.0, hit.x - 6.2));
    vec3 fog = mix(vec3(0.54, 0.43, 0.8), vec3(1.0, 0.61, 0.58), exp(-3.0 * length(rd - sunDir())));
    return mix(c, fog, haze);
}

vec3 shade(vec2 coord) {
    vec2 uv = (coord - 0.5 * u.screen.xy) / u.screen.y - u.screen.zw;
    vec3 dir = normalize(-u.eye.xyz + u.aim.xyz);
    vec3 right = normalize(cross(dir, vec3(0.0, 1.0, 0.0)));
    vec3 up = cross(right, dir);
    float focal = 1.04 - u.course.w * 0.24 * (1.0 - smoothstep(0.45, 0.95, u.screen.x / u.screen.y));
    vec3 rd = normalize(dir * focal + right * uv.x + up * uv.y);
    vec3 ro = u.eye.xyz;
    int depth = int(u.detail.x);
    int limit = int(u.detail.y);
    float px = 0.64 / u.screen.y;
    vec3 localEye = ro - u.ball.xyz;
    float b = dot(localEye, rd);
    float disc = b * b - dot(localEye, localEye) + u.ball.w * u.ball.w;
    float sphere = -b - sqrt(max(0.0, disc));
    float stopAt = 38.0;
    float aa = 2.0 * px * length(localEye) * u.ball.w;
    if (disc > aa && sphere > 0.0) { stopAt = sphere; }
    vec2 hit = trace(ro, rd, limit, depth, px, stopAt);
    vec3 col = vec3(0.0);
    if (hit.x >= 0.0 || stopAt == 38.0) { col = world(ro, rd, hit, depth, px); }
    if (disc > 0.0 && sphere > 0.0 && (hit.x < 0.0 || hit.x > sphere)) {
        vec3 n = normalize(localEye + rd * sphere);
        vec3 ref = reflect(rd, n);
        int detail = max(1, depth - 1);
        vec3 start = u.ball.xyz + n * (u.ball.w + 0.002);
        vec2 bounce = trace(start, ref, int(u.detail.z), detail, px * 2.0, 38.0);
        vec3 env = world(start, ref, bounce, detail, px * 2.0);
        float rim = pow(max(0.0, 1.0 + dot(n, rd)), 3.0);
        vec3 metal = env * vec3(0.99, 1.02, 1.07) * 1.17 - vec3(0.085, 0.09, 0.08);
        float glint = max(0.0, dot(ref, normalize(vec3(-0.48, 0.83, 0.25))));
        metal += vec3(0.54, 0.55, 0.85) * pow(glint, 6.0) + vec3(1.6) * pow(glint, 110.0);
        metal += vec3(0.53, 0.50, 0.88) * rim;
        float spec = max(0.0, dot(ref, sunDir()));
        metal += vec3(1.0, 0.87, 0.61) * pow(spec, 190.0);
        if (u.course.w > 0.5) {
            vec3 q = u.spin.xyz;
            vec3 local = n + 2.0 * cross(q, cross(q, n) - u.spin.w * n);
            float band = abs(dot(local, normalize(vec3(0.45, 0.89, 0.0))));
            metal = mix(metal, vec3(0.91, 1.0, 0.97), 0.84 * (1.0 - smoothstep(0.015, 0.044, abs(band - 0.32))));
        }
        col = mix(col, metal, smoothstep(0.0, aa, disc));
    }
    vec2 v = coord / u.screen.xy - vec2(0.5);
    col *= 1.0 - 0.64 * dot(v, v);
    return col + vec3((hash2(coord) - 0.5) * 0.008);
}
