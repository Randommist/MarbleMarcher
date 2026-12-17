// Edge-directed FXAA. Input coordinates are normalized in the native texture
// orientation on each API. Explicit LOD keeps reads valid in divergent branches.
float luma(vec3 color) {
    return dot(color, vec3(0.299, 0.587, 0.114));
}

vec3 smoothEdges(vec2 uv, vec2 px) {
    vec3 center = readColor(uv);
    float m = luma(center);
    float a = luma(readColor(uv - px));
    float b = luma(readColor(uv + vec2(px.x,-px.y)));
    float c = luma(readColor(uv + vec2(-px.x,px.y)));
    float d = luma(readColor(uv + px));
    float low = min(m, min(min(a,b),min(c,d)));
    float high = max(m, max(max(a,b),max(c,d)));
    if (high-low < max(0.03125,high*0.125)) { return center; }

    vec2 edge = vec2((c+d)-(a+b), (a+c)-(b+d));
    float bias = max((a+b+c+d)*0.03125,0.0078125);
    vec2 span = edge / (min(abs(edge.x),abs(edge.y))+bias);
    vec2 stepUV = clamp(span, vec2(-8.0), vec2(8.0))*px;
    vec3 inner = 0.5*(readColor(uv-stepUV/6.0) + readColor(uv+stepUV/6.0));
    vec3 outer = 0.5*inner + 0.25*(readColor(uv-stepUV*0.5) + readColor(uv+stepUV*0.5));
    float y = luma(outer);
    if (y < low || y > high) { return inner; }
    return outer;
}
