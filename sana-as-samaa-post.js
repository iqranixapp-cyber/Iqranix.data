import { auth, db } from "./firebase-config.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/12.17.1/firebase-auth.js";
import { collection, addDoc, doc, getDoc, serverTimestamp } from "https://www.gstatic.com/firebasejs/12.17.1/firebase-firestore.js";
import { getStorage, ref, uploadBytes, getDownloadURL } from "https://www.gstatic.com/firebasejs/12.17.1/firebase-storage.js";

const form=document.getElementById("ad-form");
const imageInput=document.getElementById("ad-images");
const preview=document.getElementById("image-preview");
const statusEl=document.getElementById("form-status");
const publishButton=document.getElementById("publish-ad");
const imageHelp=document.getElementById("image-help");
const storage=getStorage();
let currentUser=null;
let selectedImages=[];

function status(message,success=false){statusEl.textContent=message;statusEl.className="field-message"+(success?" success":"");}
function safeName(name){return String(name||"").replace(/[^a-zA-Z0-9._-]/g,"_").slice(0,90);}
function renderImages(){
 preview.replaceChildren();
 selectedImages.forEach((file,index)=>{
  const url=URL.createObjectURL(file);
  const item=document.createElement("div");item.className="preview-item";
  const img=document.createElement("img");img.src=url;img.alt="Advert photo "+(index+1);
  const remove=document.createElement("button");remove.type="button";remove.textContent="×";remove.setAttribute("aria-label","Remove photo "+(index+1));
  remove.addEventListener("click",()=>{selectedImages.splice(index,1);renderImages();});
  item.append(img,remove);
  if(index===0){const tag=document.createElement("small");tag.textContent="MAIN PHOTO";item.append(tag);}
  preview.append(item);
 });
}
imageInput.addEventListener("change",()=>{
 const incoming=Array.from(imageInput.files||[]);
 const valid=incoming.filter(f=>["image/jpeg","image/png","image/webp"].includes(f.type)&&f.size<=10*1024*1024);
 if(valid.length!==incoming.length)imageHelp.textContent="Some files were skipped. Use JPG, PNG or WEBP images up to 10 MB each.";
 else imageHelp.textContent="";
 selectedImages=selectedImages.concat(valid).slice(0,8);
 if(selectedImages.length===8&&incoming.length+selectedImages.length>8)imageHelp.textContent="Maximum 8 photos.";
 renderImages();imageInput.value="";
});
onAuthStateChanged(auth,async user=>{
 if(!user){window.location.replace("login.html?returnTo=sana-as-samaa-post.html");return;}
 currentUser=user;
 try{
  const snap=await getDoc(doc(db,"users",user.uid));
  if(!snap.exists()||snap.data().disabled===true){status("Your IQRANIX profile is unavailable or restricted. Please contact IQRANIX support.");publishButton.disabled=true;return;}
  const profile=snap.data();
  window.__sanaSellerProfile={displayName:profile.displayName||user.displayName||"IQRANIX Member",username:profile.username||"",photoURL:profile.photoURL||user.photoURL||""};
 }catch(error){console.error("Seller profile check failed",error);status("Could not verify your IQRANIX profile. Please try again.");publishButton.disabled=true;}
});
form.addEventListener("submit",async event=>{
 event.preventDefault();
 if(!currentUser){status("Please sign in to publish an advert.");return;}
 if(selectedImages.length<1){status("Please add at least one photo of the actual item.");return;}
 const title=document.getElementById("ad-title").value.trim();
 const category=document.getElementById("ad-category").value;
 const description=document.getElementById("ad-description").value.trim();
 const condition=document.getElementById("ad-condition").value;
 const price=Number(document.getElementById("ad-price").value);
 const currency=document.getElementById("ad-currency").value;
 const location=document.getElementById("ad-location").value.trim();
 if(!title||!category||!description||!condition||!Number.isFinite(price)||price<0||!location){status("Please complete all required fields.");return;}
 if(title.length>90||description.length>4000||location.length>120){status("One or more fields exceed the allowed length.");return;}
 publishButton.disabled=true;publishButton.textContent="Uploading photos…";status("Uploading your photos securely. Please keep this page open.");
 try{
  const listingRef=doc(collection(db,"marketplaceListings"));
  const imageUrls=[];
  for(let i=0;i<selectedImages.length;i++){
   const file=selectedImages[i];
   const path="marketplace/"+currentUser.uid+"/"+listingRef.id+"/"+String(i+1)+"-"+safeName(file.name);
   const fileRef=ref(storage,path);
   await uploadBytes(fileRef,file,{contentType:file.type,customMetadata:{ownerUid:currentUser.uid,listingId:listingRef.id}});
   imageUrls.push(await getDownloadURL(fileRef));
  }
  const profile=window.__sanaSellerProfile||{};
  await addDoc(collection(db,"marketplaceListings"),{
   listingId:listingRef.id,title,category,description,condition,price,currency,location,
   negotiable:document.getElementById("ad-negotiable").checked,
   sellerUid:currentUser.uid,sellerName:profile.displayName||currentUser.displayName||"IQRANIX Member",
   sellerUsername:profile.username||"",sellerPhotoURL:profile.photoURL||"",
   contactDetails:document.getElementById("ad-contact").value.trim(),
   contactViaIqranix:true,images:imageUrls,primaryImage:imageUrls[0],
   status:"active",createdAt:serverTimestamp(),updatedAt:serverTimestamp()
  });
  status("Your advert has been published.",true);
  publishButton.textContent="Published ✓";
  window.setTimeout(()=>window.location.href="sana-as-samaa.html?published=1",900);
 }catch(error){
  console.error("Marketplace advert publishing failed:",error);
  const message=error?.code==="permission-denied"?"Firebase security rules have not yet authorised marketplace advert publishing. The advert was not published.":"We could not publish this advert. Please check your connection and try again.";
  status(message);publishButton.disabled=false;publishButton.textContent="Publish advert →";
 }
});
