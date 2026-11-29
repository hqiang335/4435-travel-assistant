import jpeg from 'jpeg-js';

const concat=parts=>{const out=new Uint8Array(parts.reduce((n,p)=>n+p.length,0));let at=0;for(const part of parts){out.set(part,at);at+=part.length;}return out;};
const u32=n=>Uint8Array.of(n>>>24,(n>>>16)&255,(n>>>8)&255,n&255);
const crcTable=Array.from({length:256},(_,i)=>{for(let b=0;b<8;b++)i=i&1?0xedb88320^(i>>>1):i>>>1;return i>>>0;});
function chunk(type,data) {
  const body=concat([new TextEncoder().encode(type),data]);let crc=0xffffffff;
  for(const b of body)crc=crcTable[(crc^b)&255]^(crc>>>8);
  return concat([u32(data.length),body,u32((crc^0xffffffff)>>>0)]);
}
// Same evidence, larger pixels: one selected detail beside the full image in
// the SAME model request. No generated/reconstructed text or external service.
// Web CompressionStream keeps encoding portable to the existing Worker.
export async function officialImageDetail(bytes,mime,section='lower') {
  if(mime!=='image/jpeg')return null;
  let original;
  try{original=jpeg.decode(bytes,{useTArray:true,maxResolutionInMP:2,maxMemoryUsageInMB:32,tolerantDecoding:false});}catch{return null;}
  if(original.width<900||original.height>1400||original.width>1600)return null;
  const split=Math.floor(original.height*0.55),y0=section==='upper'?0:split;
  const rows=section==='upper'?split:original.height-y0,width=original.width*2,height=rows*2;
  if(width*height>2_000_000)return null;
  const raw=new Uint8Array((width*4+1)*height);
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
    const from=((y0+(y>>1))*original.width+(x>>1))*4,to=y*(width*4+1)+1+x*4;
    raw.set(original.data.subarray(from,from+4),to);
  }
  const compressed=new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new CompressionStream('deflate'))).arrayBuffer());
  const png=concat([Uint8Array.of(137,80,78,71,13,10,26,10),chunk('IHDR',concat([u32(width),u32(height),Uint8Array.of(8,6,0,0,0)])),chunk('IDAT',compressed),chunk('IEND',new Uint8Array())]);
  return {bytes:png,mime:'image/png',region:{x:0,y:y0,width:original.width,height:rows,scale:2}};
}
