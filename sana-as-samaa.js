(function(){
"use strict";
var intro=document.getElementById("store-welcome-screen");
var video=document.getElementById("store-welcome-video");
var sound=document.getElementById("welcome-sound");
function enterStore(){
  if(!document.body.classList.contains("store-intro-active"))return;
  document.body.classList.remove("store-intro-active");
  if(intro)intro.classList.add("is-leaving");
  if(video)video.pause();
  window.setTimeout(function(){if(intro)intro.hidden=true;},600);
}
if(video){video.muted=true;video.defaultMuted=true;var p=video.play();if(p&&p.catch)p.catch(function(){});}
if(sound&&video)sound.addEventListener("click",function(){
  video.muted=!video.muted;
  sound.setAttribute("aria-pressed",String(!video.muted));
  sound.setAttribute("aria-label",video.muted?"Turn video sound on":"Mute video sound");
  sound.innerHTML=video.muted?'<i class="fa-solid fa-volume-xmark"></i>':'<i class="fa-solid fa-volume-high"></i>';
});
if(intro)window.setTimeout(enterStore,7000);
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