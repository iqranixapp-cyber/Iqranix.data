(function(){
"use strict";
const $=id=>document.getElementById(id);
const video=$("cameraVideo"),stage=$("cameraStage"),startBtn=$("startCamera"),stopBtn=$("stopCamera"),status=$("cameraStatus");
let stream=null,detector=null,reader=null,scanLoop=0,searching=false,toastTimer=0,scanControls=null;
const FIELDS="product_name,product_name_en,brands,quantity,categories,ingredients_text,ingredients_text_en,labels,labels_tags,ingredients_analysis_tags,image_front_url,image_url,countries";
const HALAL_PROXY="https://iqranix-halal-scanner.athmanbilal16.workers.dev";
const DATABASES=[
 {name:"Open Food Facts",base:"https://world.openfoodfacts.org"},
 {name:"Open Beauty Facts",base:"https://world.openbeautyfacts.org"},
 {name:"Open Pet Food Facts",base:"https://world.openpetfoodfacts.org"},
 {name:"Open Products Facts",base:"https://world.openproductsfacts.org"}
];
function toast(message){const el=$("toast");el.textContent=message;el.classList.add("show");clearTimeout(toastTimer);toastTimer=setTimeout(()=>el.classList.remove("show"),4200)}
function setStatus(message){status.innerHTML='<i class="fa-solid fa-camera"></i> '+message}
function stopCamera(){
 if(scanLoop)cancelAnimationFrame(scanLoop);scanLoop=0;
 try{scanControls?.stop?.()}catch(e){}
 scanControls=null;
 if(reader){try{reader.reset()}catch(e){} reader=null}
 if(stream){stream.getTracks().forEach(t=>t.stop());stream=null}
 if(video){video.pause();video.srcObject=null}
 stage.classList.remove("active");startBtn.disabled=false;stopBtn.disabled=true;setStatus("Camera is off");
}
function extractProductCode(raw){
 const value=String(raw||"").trim();
 if(/^\d{8,14}$/.test(value))return value;
 // GS1 Digital Link commonly stores GTIN after /01/.
 const gs1=value.match(/(?:^|[/?#])01[=/](\d{8,14})(?:\D|$)/);
 if(gs1)return gs1[1];
 // Common product URLs include the GTIN in a path or query.
 const urlDigits=value.match(/(?:product|barcode|gtin|code)[=/:-](\d{8,14})(?:\D|$)/i);
 if(urlDigits)return urlDigits[1];
 // Only accept a URL when its path contains one unambiguous GTIN.
 if(/^https?:\/\//i.test(value)){
  try{const u=new URL(value);const matches=[...u.pathname.matchAll(/(?:^|\D)(\d{8,14})(?=\D|$)/g)].map(m=>m[1]);const unique=[...new Set(matches)];if(unique.length===1)return unique[0]}catch(e){}
 }
 return "";
}
async function startCamera(){
 if(!navigator.mediaDevices?.getUserMedia){toast("Camera access is unavailable. Enter the barcode or QR content manually.");return}
 try{
  if("BarcodeDetector" in window){
   const supported=await BarcodeDetector.getSupportedFormats();
   const formats=["qr_code","ean_13","ean_8","upc_a","upc_e","code_128","code_39","itf","codabar","data_matrix","pdf417","aztec"].filter(f=>supported.includes(f));
   if(formats.length){detector=new BarcodeDetector({formats});stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:"environment"},width:{ideal:1280},height:{ideal:720}},audio:false});video.srcObject=stream;await video.play();stage.classList.add("active");startBtn.disabled=true;stopBtn.disabled=false;setStatus("Camera ready · barcode or QR");scanLoop=requestAnimationFrame(detectNative);return}
  }
  // ZXing fallback supports QR and common retail barcode formats on browsers
  // without the native BarcodeDetector API (including many Android WebViews).
  if(window.ZXing?.BrowserMultiFormatReader){
   reader=new ZXing.BrowserMultiFormatReader();
   stage.classList.add("active");startBtn.disabled=true;stopBtn.disabled=false;setStatus("Starting compatible scanner…");
   scanControls=await reader.decodeFromVideoDevice(undefined,video,(result,error)=>{
    if(result&&!searching){const raw=result.getText();stopCamera();handleScannedValue(raw)}
   });
   setStatus("Camera ready · barcode or QR");return;
  }
  toast("This browser has no compatible camera decoder. Update Chrome or enter the code manually.");
 }catch(error){stopCamera();console.error("[IQRANIX Scanner] Camera start:",error);toast(error?.name==="NotAllowedError"?"Allow camera permission in Android settings, then try again.":"Could not start the camera. You can still enter the code manually.")}
}
async function detectNative(){
 if(!detector||!stream||searching)return;
 try{if(video.readyState>=2){const found=await detector.detect(video);if(found?.length){searching=true;const raw=found[0].rawValue;stopCamera();handleScannedValue(raw);return}}}catch(e){console.debug("Scanner frame:",e)}
 if(stream)scanLoop=requestAnimationFrame(detectNative);
}
function normalize(s){return String(s||"").toLowerCase().replace(/[_-]/g," ").replace(/\s+/g," ").trim()}
function assess(p){
 const ingredients=normalize(p.ingredients_text||p.ingredients_text_en||"");
 const labels=normalize((p.labels||"")+" "+(p.labels_tags||[]).join(" "));
 const analysis=normalize((p.ingredients_analysis_tags||[]).join(" "));
 const flags=[],strong=[];
 const rules=[
  [/\b(pork|porcine|lard|bacon|ham|prosciutto|pancetta)\b/g,"Pork or pork-derived ingredient listed",true],
  [/\b(pork gelatin|porcine gelatin)\b/g,"Pork-derived gelatin listed",true],
  [/\b(gelatin|gelatine)\b/g,"Gelatin listed — animal source is not specified",false],
  [/\b(ethanol|alcohol|wine|beer|rum|brandy|liqueur)\b/g,"Alcohol-related ingredient listed — source and use need checking",false],
  [/\b(e120|carmine|cochineal)\b/g,"E120 / carmine listed — sourcing and scholarly views may differ",false],
  [/\b(e471|e472|e473|e474|e475|e476|mono and diglycerides|glycerides)\b/g,"Fatty-acid emulsifier listed — plant or animal source is unclear",false],
  [/\b(e631|e635|disodium inosinate|disodium guanylate)\b/g,"Flavour enhancer listed — source should be confirmed",false],
  [/\b(e542|bone phosphate|animal rennet)\b/g,"Potentially animal-derived additive listed — verify its source",false]
 ];
 rules.forEach(([re,label,isStrong])=>{if(re.test(ingredients)){flags.push(label);if(isStrong)strong.push(label)}});
 let title="Unverified",message="There is not enough reliable information in the database to assess this product.",kind="",halalText="No independently verified halal certificate details were found in this product record.";
 if(strong.length){title="Potential non-halal ingredient";message="The listed ingredients include an item commonly understood to be non-halal. Check the current packaging and contact the manufacturer if needed.";kind="alert"}
 else if(flags.length){title="Ingredients need checking";message="Some ingredients may depend on their source or processing. This is not a halal or haram ruling.";kind="warn"}
 else if(/\bhalal\b/.test(labels)){title="Halal label reported";message="A halal label appears in the database. Confirm that the mark on the physical pack belongs to a recognised certifier and covers this exact product.";kind="good";halalText="The product record includes a halal label; IQRANIX has not independently verified the certificate."}
 else if(/en vegan|vegan/.test(analysis)){title="Vegan label reported";message="The database marks this product as vegan. Vegan status does not by itself establish halal certification.";kind="good"}
 else if(ingredients){title="No flagged ingredient detected";message="No item from our current ingredient-check list was detected in the available text. This is not proof that the product is halal.";kind="warn"}
 return {title,message,kind,flags,halalText,ingredients:p.ingredients_text||p.ingredients_text_en||"No ingredient list is available."};
}
function renderProduct(p,code,dbName){
 $("resultSection").hidden=false;$("resultCode").textContent="CODE · "+code;
 $("productName").textContent=p.product_name||p.product_name_en||"Unnamed product";
 $("productBrand").textContent=p.brands||"PRODUCT DETAILS";
 $("productMeta").textContent=[p.quantity,p.categories].filter(Boolean).join(" · ")||"Product information from "+dbName;
 const image=p.image_front_url||p.image_url;
 if(image){$("productImage").src=image;$("productImage").hidden=false;$("productImageFallback").hidden=true;$("productImage").onerror=()=>{$("productImage").hidden=true;$("productImageFallback").hidden=false}}
 else{$("productImage").hidden=true;$("productImageFallback").hidden=false}
 const a=assess(p),card=$("assessmentCard");card.className="assessment-card "+a.kind;
 $("assessmentIcon").innerHTML=a.kind==="good"?'<i class="fa-solid fa-check"></i>':a.kind==="alert"?'<i class="fa-solid fa-triangle-exclamation"></i>':a.kind==="warn"?'<i class="fa-solid fa-magnifying-glass"></i>':'<i class="fa-solid fa-circle-question"></i>';
 $("assessmentTitle").textContent=a.title;$("assessmentText").textContent=a.message;$("ingredientsText").textContent=a.ingredients;$("halalText").textContent=a.halalText;
 const list=$("flagList");list.replaceChildren();a.flags.forEach(label=>{const li=document.createElement("li");li.textContent=label;list.appendChild(li)});$("flagCard").hidden=!a.flags.length;
 $("updatedAt").textContent="";$("sourceLink").textContent=dbName;$("sourceLink").href=DATABASES.find(x=>x.name===dbName)?.base||"https://world.openfoodfacts.org/";
 $("resultSection").scrollIntoView({behavior:"smooth",block:"start"});
}
async function fetchWithTimeout(url,ms=10000){
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),ms);
 try{return await fetch(url,{method:"GET",mode:"cors",credentials:"omit",cache:"no-store",headers:{Accept:"application/json"},signal:controller.signal})}
 finally{clearTimeout(timer)}
}
async function lookupProduct(code){
 const button=$("barcodeForm").querySelector("button");button.disabled=true;button.innerHTML='<i class="fa-solid fa-spinner fa-spin"></i>';
 toast("Searching product databases…");
 let lastError=null;
 try{
  // Preferred route: IQRANIX Cloudflare proxy (server-side User-Agent + CORS).
  try{
   const proxied=await fetchWithTimeout(HALAL_PROXY+"/product/"+encodeURIComponent(code),10000);
   if(proxied.ok){const result=await proxied.json();if(result?.found&&result.product){renderProduct(result.product,code,"Open Food Facts");toast("Product details found.");return}}
  }catch(proxyError){console.info("[IQRANIX Scanner] Proxy unavailable; trying public endpoints.",proxyError)}
  for(const db of DATABASES){
   for(const version of ["v3.6","v2"]){
    const url=db.base+"/api/"+version+"/product/"+encodeURIComponent(code)+".json?fields="+encodeURIComponent(FIELDS);
    try{
     const response=await fetchWithTimeout(url,9000);
     if(!response.ok){lastError=new Error(db.name+" returned HTTP "+response.status);continue}
     const data=await response.json();
     if(data?.status===1&&data.product){renderProduct(data.product,code,db.name);toast("Product details found in "+db.name+".");return}
     if(data?.product&&Object.keys(data.product).length>1){renderProduct(data.product,code,db.name);toast("Product details found in "+db.name+".");return}
    }catch(error){lastError=error;console.warn("[IQRANIX Scanner] "+db.name+" "+version,error)}
   }
  }
  $("resultSection").hidden=true;
  if(lastError&&lastError.name==="AbortError")toast("Product databases are taking too long to respond. Please retry.");
  else if(lastError)toast("The databases could not be reached from this connection. Try again or check your internet connection.");
  else toast("Code scanned successfully, but no matching product is listed in the supported databases yet.");
 }finally{searching=false;button.disabled=false;button.innerHTML='<i class="fa-solid fa-arrow-right"></i>'}
}
function handleScannedValue(raw){
 const value=String(raw||"").trim(),code=extractProductCode(value);
 $("qrContentCard").hidden=false;$("qrContentText").textContent=value;
 const qrLink=$("qrOpenLink");
 if(/^https?:\\/\\//i.test(value)){try{const safe=new URL(value);if(safe.protocol==="https:"||safe.protocol==="http:"){qrLink.href=safe.href;qrLink.hidden=false}else qrLink.hidden=true}catch(e){qrLink.hidden=true}}else qrLink.hidden=true;
 if(code){$("qrContentCard").hidden=true;$("barcodeInput").value=code;lookupProduct(code);return}
 if(/^https?:\/\//i.test(value)){
  const safeUrl=new URL(value);
  $("resultSection").hidden=false;$("resultCode").textContent="QR CODE";
  $("productName").textContent="QR link detected";$("productBrand").textContent="QR CONTENT";
  $("productMeta").textContent=safeUrl.hostname+" · This QR code does not contain a recognised product GTIN.";
  $("assessmentCard").className="assessment-card warn";$("assessmentTitle").textContent="Link scanned — not a product match";
  $("assessmentText").textContent="We read the QR code, but it does not contain a product identifier we can verify. Review the destination before opening it.";
  $("ingredientsText").textContent="No product ingredients were provided by this QR code.";
  $("halalText").textContent="A QR link alone is not evidence of halal certification.";
  $("flagCard").hidden=true;$("productImage").hidden=true;$("productImageFallback").hidden=false;
  $("resultSection").scrollIntoView({behavior:"smooth",block:"start"});toast("QR code read. Its contents are displayed below.");return;
 }
 $("resultSection").hidden=false;$("resultCode").textContent="QR CODE";$("productName").textContent="QR content decoded";$("productBrand").textContent="QR CONTENT";$("productMeta").textContent="This QR code contains text, not a recognised product identifier."; $("assessmentCard").className="assessment-card";$("assessmentTitle").textContent="Content successfully read";$("assessmentText").textContent="This code was decoded, but it does not identify a product in the supported databases.";$("ingredientsText").textContent="Not applicable to this QR code.";$("halalText").textContent="A QR code is not proof of halal certification.";$("flagCard").hidden=true;$("productImage").hidden=true;$("productImageFallback").hidden=false;$("resultSection").scrollIntoView({behavior:"smooth",block:"start"});toast("QR code read successfully.");$("barcodeInput").value=value;
}
function submitLookup(raw){
 const value=String(raw||"").trim(),code=extractProductCode(value);
 if(code){lookupProduct(code);return}
 if(value){handleScannedValue(value);return}
 toast("Enter a barcode number or scan a QR code.");
}
$("startCamera").addEventListener("click",startCamera);
$("stopCamera").addEventListener("click",stopCamera);
$("barcodeForm").addEventListener("submit",e=>{e.preventDefault();stopCamera();submitLookup($("barcodeInput").value)});
$("scanAnother").addEventListener("click",()=>{$("resultSection").hidden=true;$("barcodeInput").value="";$("barcodeInput").focus();window.scrollTo({top:0,behavior:"smooth"})});
document.addEventListener("visibilitychange",()=>{if(document.hidden)stopCamera()});
window.addEventListener("pagehide",stopCamera);
})();