// Read the already rendered avatar canvas without allocating ImageData each frame.
// WebGL rows are bottom-up; both host transports expect top-down RGBA bytes.
export class FrameCapture {
 // The canvas holds colors already multiplied by alpha. The Windows virtual camera
 // hands ARGB to receivers that multiply again, so it needs the plain colors back.
 // Syphon frames stay as rendered.
 constructor(renderer,width,height,straightAlpha=!!globalThis.chrome?.webview){
  this.straightAlpha=straightAlpha;
  this.gl=renderer.getContext();this.width=width;this.height=height;
  this.raw=new Uint8Array(width*height*4);this.pixels=new Uint8Array(this.raw.length);
  this.words=new Uint32Array(this.pixels.buffer);
  const stride=width*4;
  this.rows=Array.from({length:height},(_,y)=>this.raw.subarray(y*stride,(y+1)*stride));
 }
 read(){
  const gl=this.gl;
  gl.readPixels(0,0,this.width,this.height,gl.RGBA,gl.UNSIGNED_BYTE,this.raw);
  const stride=this.width*4;
  for(let y=0;y<this.height;y++)this.pixels.set(this.rows[y],(this.height-y-1)*stride);
  if(this.straightAlpha)this.unpremultiply();
  return this.pixels;
 }
 unpremultiply(){
  const words=this.words,pixels=this.pixels;
  for(let i=0;i<words.length;i++){
   const alpha=words[i]>>>24;
   if(alpha===0||alpha===255)continue;
   const p=i*4,scale=255/alpha;
   pixels[p]=Math.min(255,pixels[p]*scale+.5);
   pixels[p+1]=Math.min(255,pixels[p+1]*scale+.5);
   pixels[p+2]=Math.min(255,pixels[p+2]*scale+.5);
  }
 }
}
