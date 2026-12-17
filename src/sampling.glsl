// Ray-marched silhouettes are inside a single full-screen triangle. Sample
// different ray origins on the pixel footprint before resolving its colour.
// u.eye.w is the number of rays per pixel. The camera uses only xyz.
vec3 pixelColor(vec2 coord) {
    int rays = int(u.eye.w);
    vec3 total = vec3(0.0);
    vec2 offset = vec2(0.0);
    if (rays == 2) { offset = vec2(0.25, 0.25); }
    if (rays == 4) { offset = vec2(0.375, 0.125); }
    for (int i = 0; i < rays; i++) {
        total += shade(coord + offset);
        if (rays == 4) {
            offset = vec2(-offset.y,offset.x);
        } else {
            offset = -offset;
        }
    }
    return total / float(rays);
}
