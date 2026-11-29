const vertex = `attribute vec2 position;void main(){gl_Position=vec4(position,0.,1.);}`;
const fragment = `precision highp float;
uniform vec2 size; uniform vec2 center; uniform float radius;uniform float bearing;uniform float pitch;
uniform vec3 front,right,up;
uniform sampler2D atlas;
uniform bool hasAtlas;
uniform float zoom;
uniform float dark;
const vec3 light = vec3(-.448,.591,.670);
float gridStroke(float coordinate, float width, float projectedPixel){
  // Normalize the angular spacing to the screen so the grid stays a hairline as the camera moves.
  #ifdef GRID_DERIVATIVES
  float pixel = max(fwidth(coordinate),.00001);
  #else
  float pixel = max(projectedPixel,.00001);
  #endif
  float distance = abs(fract(coordinate+.5)-.5);
  return (1.-smoothstep(.22,width,distance/pixel))*(1.-smoothstep(.09,.29,pixel));
}
void main(){
  vec2 pixel=vec2(gl_FragCoord.x,size.y-gl_FragCoord.y);
  vec2 plane=(pixel-center)/radius;
  plane.y=-plane.y/cos(pitch);
  plane=mat2(cos(bearing),sin(bearing),-sin(bearing),cos(bearing))*plane;
  float r=length(plane);
  if(r>1.){
    float edge=r-1.;
    float facing=clamp(dot(normalize(plane),normalize(light.xy)),0.,1.);
    float halo=(.32*exp(-160.*edge)+.12*exp(-38.*edge))*(.48+.52*facing);
    gl_FragColor=vec4(mix(mix(vec3(.26,.31,.36),vec3(.34,.28,.52),dark),mix(vec3(.56,.63,.70),vec3(.48,.57,.82),dark),facing),halo);
    return;
  }
  float z=sqrt(max(0.,1.-r*r));
  vec3 position=normalize(right*plane.x+up*plane.y+front*z);
  vec2 uv=vec2(atan(position.y,position.x)/6.2831853+.5,.5-asin(position.z)/3.14159265);
  vec3 map=hasAtlas?texture2D(atlas,uv).rgb:vec3(.067,.102,.176);
  float facing=clamp(dot(vec3(plane,z),light),0.,1.);
  vec3 shade=map*(.78+.30*facing)+vec3(.014,.012,.026);
  shade+=mix(vec3(.045,.052,.062),vec3(.057,.046,.11),dark)*pow(1.-z,4.);
  if(zoom<8.){
    // Fifteen-degree lines with a stronger stroke every thirty degrees.
    float pixel=3.82/max(radius*max(z,.16),1.);
    float longitudePixel=pixel/max(length(position.xy),.12);
    float minor=max(gridStroke(uv.x*24.,.89,longitudePixel),gridStroke(uv.y*12.,.89,pixel));
    float major=max(gridStroke(uv.x*12.,1.18,longitudePixel*.5),gridStroke(uv.y*6.,1.18,pixel*.5));
    float strength=(.19*minor+.28*major)*smoothstep(.035,.42,z)*(1.-smoothstep(2.7,8.,zoom));
    shade=mix(shade,mix(vec3(.52,.58,.64),vec3(.45,.53,.73),dark),strength);
  }
  gl_FragColor=vec4(shade,1.);
}`;
export function createSphere(canvas, onLoss) {
  const gl = canvas.getContext("webgl", {
    alpha: true,
    antialias: false,
    depth: false,
    premultipliedAlpha: false,
  });
  if (!gl) throw Error("3D rendering is unavailable.");
  const program = gl.createProgram(),
    shaders = [];
  function attach(type, code) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, code);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS))
      throw Error("Globe shader unavailable.");
    gl.attachShader(program, shader);
    shaders.push(shader);
  }
  attach(gl.VERTEX_SHADER, vertex);
  const derivatives = gl.getExtension("OES_standard_derivatives");
  const header = derivatives
    ? "#extension GL_OES_standard_derivatives : enable\n#define GRID_DERIVATIVES\n"
    : "";
  attach(gl.FRAGMENT_SHADER, header + fragment);
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS))
    throw Error("Globe shader unavailable.");
  gl.useProgram(program);
  const buffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(
    gl.ARRAY_BUFFER,
    new Float32Array([-1, -1, 3, -1, -1, 3]),
    gl.STATIC_DRAW,
  );
  const p = gl.getAttribLocation(program, "position");
  gl.enableVertexAttribArray(p);
  gl.vertexAttribPointer(p, 2, gl.FLOAT, false, 0, 0);
  const atlas = gl.createTexture();
  const maxSize = gl.getParameter(gl.MAX_TEXTURE_SIZE);
  gl.bindTexture(gl.TEXTURE_2D, atlas);
  gl.texImage2D(
    gl.TEXTURE_2D,
    0,
    gl.RGBA,
    1,
    1,
    0,
    gl.RGBA,
    gl.UNSIGNED_BYTE,
    null,
  );
  for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T])
    gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE);
  for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER])
    gl.texParameteri(gl.TEXTURE_2D, k, gl.LINEAR);
  let current = null;
  function upload(image) {
    if (!image || current === image) return;
    let source = image;
    if (image.width > maxSize) {
      source = document.createElement("canvas");
      source.width = maxSize;
      source.height = Math.round((image.height * maxSize) / image.width);
      source
        .getContext("2d")
        .drawImage(image, 0, 0, source.width, source.height);
    }
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
    const powerOfTwo = (side) => (side & (side - 1)) === 0;
    if (powerOfTwo(source.width) && powerOfTwo(source.height)) {
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
      gl.texParameteri(
        gl.TEXTURE_2D,
        gl.TEXTURE_MIN_FILTER,
        gl.LINEAR_MIPMAP_LINEAR,
      );
      gl.generateMipmap(gl.TEXTURE_2D);
    }
    current = image;
  }
  const uniforms = Object.fromEntries(
    [
      "size",
      "center",
      "radius",
      "bearing",
      "pitch",
      "front",
      "right",
      "up",
      "hasAtlas",
      "zoom",
      "dark",
    ].map((name) => [name, gl.getUniformLocation(program, name)]),
  );
  canvas.addEventListener("webglcontextlost", onLoss);
  return {
    draw(frame, image, zoom) {
      upload(image);
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.uniform2f(uniforms.size, canvas.width, canvas.height);
      gl.uniform2f(uniforms.center, frame.x * frame.dpr, frame.y * frame.dpr);
      gl.uniform1f(uniforms.radius, frame.r * frame.dpr);
      gl.uniform1f(uniforms.pitch, frame.pitch);
      gl.uniform1f(uniforms.bearing, frame.bearing);
      for (const k of ["front", "right", "up"])
        gl.uniform3fv(uniforms[k], frame[k]);
      gl.uniform1i(uniforms.hasAtlas, !!current);
      gl.uniform1f(uniforms.zoom, zoom);
      // Dark mode restores the original violet globe; light mode uses neutral slate.
      gl.uniform1f(uniforms.dark, document.documentElement.dataset.theme === "dark" ? 1 : 0);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    },
    destroy() {
      canvas.removeEventListener("webglcontextlost", onLoss);
      for (const shader of shaders) gl.deleteShader(shader);
      gl.deleteTexture(atlas);
      gl.deleteBuffer(buffer);
      gl.deleteProgram(program);
      gl.getExtension("WEBGL_lose_context")?.loseContext();
    },
  };
}
