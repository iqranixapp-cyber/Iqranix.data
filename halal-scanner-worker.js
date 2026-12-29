const ALLOWED_ORIGINS = new Set(["https://iqranixapp-cyber.github.io","https://localhost","http://localhost","capacitor://localhost"]);
const BASES = [
  "https://world.openfoodfacts.org",
  "https://world.openbeautyfacts.org",
  "https://world.openpetfoodfacts.org",
  "https://world.openproductsfacts.org"
];
const FIELDS = "product_name,product_name_en,brands,quantity,categories,ingredients_text,ingredients_text_en,labels,labels_tags,ingredients_analysis_tags,image_front_url,image_url,countries";
const MAX_UPSTREAM_BYTES = 1_000_000;
const UPSTREAM_TIMEOUT_MS = 7000;
function reply(data,status=200,origin="https://iqranixapp-cyber.github.io"){
  return new Response(JSON.stringify(data),{status,headers:{
    "Content-Type":"application/json; charset=utf-8",
    "Cache-Control":status >= 400 ? "no-store" : "public, max-age=300, s-maxage=900",
    "X-Content-Type-Options":"nosniff",
    "Referrer-Policy":"no-referrer",
    "Access-Control-Allow-Origin":origin,
    "Access-Control-Allow-Methods":"GET, OPTIONS",
    "Access-Control-Allow-Headers":"Content-Type",
    "Vary":"Origin"
  }});
}
export default {
 async fetch(request){
  const origin=request.headers.get("Origin")||"";
  if(request.method==="OPTIONS"){
   if(!ALLOWED_ORIGINS.has(origin))return new Response(null,{status:403});
   return new Response(null,{status:204,headers:{
    "Access-Control-Allow-Origin":origin,
    "Access-Control-Allow-Methods":"GET, OPTIONS",
    "Access-Control-Allow-Headers":"Content-Type",
    "Access-Control-Max-Age":"86400",
    "X-Content-Type-Options":"nosniff",
    "Vary":"Origin"
   }});
  }
  if(!ALLOWED_ORIGINS.has(origin))return reply({error:"Origin not allowed"},403,"null");
  if(request.method!=="GET")return reply({error:"Method not allowed"},405,origin);
  const url=new URL(request.url);
  const match=url.pathname.match(/^\/product\/(\d{8,14})$/);
  if(!match)return reply({error:"Use /product/{barcode}"},400,origin);
  const code=match[1];
  for(const base of BASES){
   for(const version of ["v3.6","v2"]){
    try{
     const upstream=await fetch(base+"/api/"+version+"/product/"+code+".json?fields="+encodeURIComponent(FIELDS),{
      headers:{"Accept":"application/json","User-Agent":"IQRANIX-Halal-Scanner/1.0 (https://iqranixapp-cyber.github.io)"},
      signal:AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
      cf:{cacheTtl:300,cacheEverything:true}
     });
     if(!upstream.ok)continue;
     const contentLength=Number(upstream.headers.get("content-length")||0);
     if(contentLength>MAX_UPSTREAM_BYTES)continue;
     const raw=await upstream.text();
     if(new TextEncoder().encode(raw).byteLength>MAX_UPSTREAM_BYTES)continue;
     const contentType=upstream.headers.get("content-type")||"";
     if(!contentType.toLowerCase().includes("application/json"))continue;
     let data;
     try{data=JSON.parse(raw);}catch{continue;}
     if(data?.status===1&&data.product&&typeof data.product==="object"){
      return reply({found:true,source:base,code,product:data.product},200,origin);
     }
    }catch(error){console.error("Open Facts lookup failed",base,version,String(error));}
   }
  }
  return reply({found:false,code,message:"No matching product record was found in the supported databases."},200,origin);
 }
};