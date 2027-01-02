(function(){
"use strict";
var intro=document.getElementById("store-welcome-screen");
function enterStore(){
  if(!document.body.classList.contains("store-intro-active"))return;
  document.body.classList.remove("store-intro-active");
  if(intro)intro.classList.add("is-leaving");
  window.setTimeout(function(){if(intro)intro.hidden=true;},700);
}
if(intro)window.setTimeout(enterStore,7000);
var logoImages=document.querySelectorAll(".intro-logo,.brand-logo");
logoImages.forEach(function(img){img.addEventListener("error",function(){img.hidden=true;});});
var categoryLinks=document.querySelectorAll("[data-category]");
var heading=document.getElementById("listing-heading"),filter=document.getElementById("listing-filter");
var activeCategory="All";
categoryLinks.forEach(function(link){link.addEventListener("click",function(){
  activeCategory=link.getAttribute("data-category")||"All";
  if(heading)heading.textContent=activeCategory+" adverts";
  if(filter)filter.textContent=activeCategory;
});});
var search=document.getElementById("store-search");
if(search)search.addEventListener("submit",function(e){
  e.preventDefault();
  var q=(document.getElementById("store-query").value||"").trim();
  if(heading)heading.textContent=q?'Results for “'+q+'”':(activeCategory==="All"?"Explore adverts":activeCategory+" adverts");
  document.getElementById("listings").scrollIntoView({behavior:"smooth",block:"start"});
});
var seller=document.getElementById("seller-query"),clear=document.getElementById("seller-search-clear");
if(clear&&seller)clear.addEventListener("click",function(){seller.value="";seller.dispatchEvent(new Event("input",{bubbles:true}));});
})();