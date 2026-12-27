(function(){
"use strict";
var $=function(id){return document.getElementById(id)};
var video=$("cameraVideo"),stage=$("cameraStage"),startBtn=$("startCamera"),stopBtn=$("stopCamera"),status=$("cameraStatus"),placeholder=$("cameraPlaceholder");
var stream=null,detector=null,scanLoop=0,searching=false,toastTimer=0;
var OFF_FIELDS="product_name,product_name_en,brands,quantity,categories,ingredients_text,ingredients_text_en,labels,labels_tags,ingredients_analysis_tags,image_front_url,image_url,countries";
function toast(message){var el=$("toast");el.textContent=message;el.classList.add("show");clearTimeout(toastTimer);toastTimer=setTimeout(function(){el.classList.remove("show")},3200)}
function setCameraStatus(message){status.innerHTML='<i class="fa-solid fa-camera"></i> '+message}
function stopCamera(){
 if(scanLoop)cancelAnimationFrame(scanLoop);scanLoop=0;
 if(stream){stream.getTracks().forEach(function(track){track.stop()});stream=null}
 video.pause();video.srcObject=null;stage.classList.remove("active");startBtn.disabled=false;stopBtn.disabled=true;setCameraStatus("Camera is off");
}
async function startCamera(){
 if(!navigator.mediaDevices||!navigator.mediaDevices.getUserMedia){toast("Camera access is not available here. Enter the barcode below.");return}
 if(!("BarcodeDetector" in window)){toast("Automatic barcode scanning is not supported by this browser. Please enter the barcode number below.");return}
 try{
  var supported=await window.BarcodeDetector.getSupportedFormats();
  var formats=["ean_13","ean_8","upc_a","upc_e","code_128","itf"].filter(function(f){return supported.indexOf(f)!==-1});
  if(!formats.length){toast("This browser cannot read common product barcodes. Please enter the number manually.");return}
  detector=new window.BarcodeDetector({formats:formats});
  stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:"environment"},width:{ideal:1280},height:{ideal:720}},audio:false});
  video.srcObject=stream;await video.play();stage.classList.add("active");startBtn.disabled=true;stopBtn.disabled=false;setCameraStatus("Camera ready · hold steady");
  scanLoop=requestAnimationFrame(detectFrame);
 }catch(error){stopCamera();console.warn("[IQRANIX Halal Scanner] Camera:",error);toast(error&&error.name==="NotAllowedError"?"Allow camera access in your browser, or enter the barcode manually.":"Could not start the camera. Please enter the barcode manually.")}
}
async function detectFrame(){
 if(!detector||!stream||searching)return;
 try{
  if(video.readyState>=2){
   var codes=await detector.detect(video);
   if(codes&&codes.length&&codes[0].rawValue){searching=true;var code=codes[0].rawValue;stopCamera();$("barcodeInput").value=code;lookupProduct(code);return}
  }
 }catch(error){console.debug("[IQRANIX] Barcode detection frame:",error)}
 if(stream)scanLoop=requestAnimationFrame(detectFrame);
}
function normalize(text){return String(text||"").toLowerCase().replace(/[_-]/g," ").replace(/\s+/g," ").trim()}
function unique(arr){return Array.from(new Set(arr))}
function assess(product){
 var ingredients=normalize(product.ingredients_text||product.ingredients_text_en||"");
 var labels=normalize((product.labels||"")+" "+((product.labels_tags||[]).join(" ")));
 var analysis=normalize((product.ingredients_analysis_tags||[]).join(" "));
 var flags=[],strong=[];
 var rules=[
  {re:/\b(pork|porcine|lard|bacon|ham|prosciutto|pancetta)\b/g,label:"Pork or pork-derived ingredient listed",level:"strong"},
  {re:/\b(pork gelatin|porcine gelatin)\b/g,label:"Pork-derived gelatin listed",level:"strong"},
  {re:/\b(gelatin|gelatine)\b/g,label:"Gelatin listed — its animal source is not specified",level:"check"},
  {re:/\b(ethanol|alcohol|wine|beer|rum|brandy|liqueur)\b/g,label:"Alcohol-related ingredient listed — source and use need checking",level:"check"},
  {re:/\b(e120|carmine|cochineal)\b/g,label:"E120 / carmine listed — halal views and sourcing may differ",level:"check"},
  {re:/\b(e471|e472|e473|e474|e475|e476|mono and diglycerides|glycerides)\b/g,label:"Fatty-acid emulsifier listed — plant or animal source is unclear",level:"check"},
  {re:/\b(e631|e635|disodium inosinate|disodium guanylate)\b/g,label:"Flavour enhancer listed — source should be confirmed",level:"check"},
  {re:/\b(e542|bone phosphate|animal rennet)\b/g,label:"Potentially animal-derived additive listed — verify its source",level:"check"}
 ];
 rules.forEach(function(rule){if(rule.re.test(ingredients)){flags.push(rule.label);if(rule.level==="strong")strong.push(rule.label)}rule.re.lastIndex=0});
 var halalClaim=/\bhalal\b/.test(labels),offVegan=/en vegan|vegan/.test(analysis),offVegetarian=/en vegetarian|vegetarian/.test(analysis);
 var title="Unverified",message="The database does not contain enough reliable information to determine this product's halal status.",kind="",halalText="No halal certification details were found in the available product record.";
 if(strong.length){title="Potential non-halal ingredient";message="The listed ingredients include an item commonly understood to be non-halal. Check the current packaging and contact the manufacturer if needed.";kind="alert"}
 else if(flags.length){title="Ingredients need checking";message="One or more ingredients may depend on their source or processing. This result is not a halal or haram ruling.";kind="warn"}
 else if(halalClaim){title="Halal claim listed";message="The product record includes a halal label. Confirm that the mark on the physical pack belongs to a recognised certifier and applies to this exact product.";kind="good";halalText="A halal label is listed in the product database, but the database entry does not independently verify the certificate or certifier."}
 else if(offVegan){title="No obvious animal ingredient flagged";message="The database marks this product as vegan. That does not establish halal certification or resolve every processing-related question.";kind="good"}
 else if(offVegetarian){title="No obvious meat ingredient flagged";message="The database marks this product as vegetarian. This alone does not establish halal status; inspect additives and certification.";kind="warn"}
 else if(ingredients){title="No obvious concern found";message="No flagged ingredient was detected in the available text. This is not proof that the product is halal.";kind="warn"}
 return {title:title,message:message,kind:kind,flags:flags,halalText:halalText,ingredients:product.ingredients_text||product.ingredients_text_en||"No ingredient list is available in the database."};
}
function showProduct(product,barcode){
 var section=$("resultSection");section.hidden=false;$("resultCode").textContent="BARCODE · "+barcode;
 var name=product.product_name||product.product_name_en||"Unnamed product";
 $("productName").textContent=name;$("productBrand").textContent=product.brands||"PRODUCT DETAILS";
 $("productMeta").textContent=[product.quantity,product.categories].filter(Boolean).join(" · ")||"Product details supplied by Open Food Facts";
 var image=product.image_front_url||product.image_url;
 if(image){$("productImage").src=image;$("productImage").hidden=false;$("productImageFallback").hidden=true;$("productImage").onerror=function(){$("productImage").hidden=true;$("productImageFallback").hidden=false}}
 else{$("productImage").hidden=true;$("productImageFallback").hidden=false}
 var a=assess(product),card=$("assessmentCard");card.className="assessment-card "+a.kind;
 $("assessmentIcon").innerHTML=a.kind==="good"?'<i class="fa-solid fa-check"></i>':a.kind==="alert"?'<i class="fa-solid fa-triangle-exclamation"></i>':a.kind==="warn"?'<i class="fa-solid fa-magnifying-glass"></i>':'<i class="fa-solid fa-circle-question"></i>';
 $("assessmentTitle").textContent=a.title;$("assessmentText").textContent=a.message;
 $("ingredientsText").textContent=a.ingredients;$("halalText").textContent=a.halalText;
 var flagCard=$("flagCard"),list=$("flagList");list.innerHTML="";
 if(a.flags.length){a.flags.forEach(function(flag){var li=document.createElement("li");li.textContent=flag;list.appendChild(li)});flagCard.hidden=false}else flagCard.hidden=true;
 $("updatedAt").textContent="";section.scrollIntoView({behavior:"smooth",block:"start"});
}
async function lookupProduct(raw){
 var barcode=String(raw||"").trim().replace(/\s+/g,"");
 if(!/^\d{8,14}$/.test(barcode)){toast("Enter a valid product barcode (8–14 digits).");searching=false;return}
 searching=true;var button=$("barcodeForm").querySelector("button");button.disabled=true;button.innerHTML='<i class="fa-solid fa-spinner fa-spin"></i>';toast("Looking up product…");
 try{
  var response=await fetch("https://world.openfoodfacts.org/api/v2/product/"+encodeURIComponent(barcode)+".json?fields="+OFF_FIELDS,{headers:{"Accept":"application/json"}});
  if(!response.ok)throw new Error("Lookup request failed");
  var data=await response.json();
  if(data.status!==1||!data.product){$("resultSection").hidden=true;toast("No product record found for this barcode. Check the number or try another product.");return}
  showProduct(data.product,barcode);toast("Product details loaded. Review the ingredient notes carefully.");
 }catch(error){console.error("[IQRANIX Halal Scanner] Lookup:",error);toast("Could not reach the product database. Check your connection and try again.")}
 finally{searching=false;button.disabled=false;button.innerHTML='<i class="fa-solid fa-arrow-right"></i>'}
}
$("startCamera").addEventListener("click",startCamera);
$("stopCamera").addEventListener("click",stopCamera);
$("barcodeForm").addEventListener("submit",function(event){event.preventDefault();stopCamera();lookupProduct($("barcodeInput").value)});
$("scanAnother").addEventListener("click",function(){$("resultSection").hidden=true;$("barcodeInput").value="";$("barcodeInput").focus();window.scrollTo({top:0,behavior:"smooth"})});
document.addEventListener("visibilitychange",function(){if(document.hidden)stopCamera()});
window.addEventListener("pagehide",stopCamera);
})();