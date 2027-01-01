(function(){
"use strict";
var video=document.getElementById("store-welcome-video");
var sound=document.getElementById("welcome-sound");
var note=document.getElementById("video-note");
if(video){
  video.muted=true;
  video.defaultMuted=true;
  var play=video.play();
  if(play&&typeof play.catch==="function") play.catch(function(){if(note)note.textContent="Welcome to Sana As-Samaa Store";});
  video.addEventListener("error",function(){if(note)note.textContent="Welcome to Sana As-Samaa Store";});
  video.addEventListener("playing",function(){if(note)note.textContent="SANA AS-SAMAA · POWERED BY IQRANIX";});
}
if(video&&sound){
  sound.addEventListener("click",function(){
    video.muted=!video.muted;
    sound.setAttribute("aria-pressed",String(!video.muted));
    sound.setAttribute("aria-label",video.muted?"Video is muted":"Mute welcome video");
    sound.innerHTML=video.muted?'<i class="fa-solid fa-volume-xmark"></i>':'<i class="fa-solid fa-volume-high"></i>';
  });
}
var categoryLinks=document.querySelectorAll("[data-category]");
var heading=document.getElementById("listing-heading");
var filter=document.getElementById("listing-filter");
categoryLinks.forEach(function(link){link.addEventListener("click",function(){
  var category=link.getAttribute("data-category")||"All";
  if(heading)heading.textContent=category+" adverts";
  if(filter)filter.textContent=category;
});});
var search=document.getElementById("store-search");
if(search)search.addEventListener("submit",function(event){
  event.preventDefault();
  var query=(document.getElementById("store-query").value||"").trim();
  var location=(document.getElementById("store-location").value||"").trim();
  if(heading)heading.textContent=query?"Results for “"+query+"”":"Explore adverts";
  if(filter)filter.textContent=location||"All locations";
  document.getElementById("listings").scrollIntoView({behavior:"smooth",block:"start"});
});
})();