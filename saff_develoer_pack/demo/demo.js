const badges = [
  ['first_step','First Step','Your first verified congregational Salat check-in.'],
  ['week_one','Week One','Congregational Salat on three days within seven days.'],
  ['seven_day_steady','Seven-Day Steady','Congregational Salat on seven consecutive days.'],
  ['early_riser','Early Riser','Five distinct verified Fajr prayers.'],
  ['night_light','Night Light','Five distinct verified Isha prayers.'],
  ['on_the_path','On the Path','Ten distinct verified Salat attendances.'],
  ['active_together','Active Together','Attend an SEJ activity and its congregational Salat.'],
  ['open_mind','Open Mind','Attend two separate Tarbiyyat Q&A sessions.'],
  ['month_by_month','Month by Month','Check in to Salat in three separate calendar months.'],
];
const gallery = document.getElementById('gallery');
const modalRoot = document.getElementById('modal-root');
const feedback = document.getElementById('feedback');
let hasCheckedIn = false;
let previousFocus = null;
let activeCloseHandler = null;
let cardIndex = 0;

function escapeHtml(s) { return s.replace(/[&<>"']/g, (char) => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char])); }
function openBadge(key) {
  const item = badges.find(([id]) => id === key);
  if (!item) return;
  const [id, name, desc] = item;
  previousFocus = document.activeElement;
  const particles = Array.from({length:18},(_,i)=>`<span class="particle" style="--angle:${i*20}deg;--distance:${95+(i%4)*17}px;--delay:${(i%5)*24}ms;--particle-color:${['#e7b65a','#3cd4c1','#f8e8b2'][i%3]}"></span>`).join('');
  modalRoot.innerHTML = `
    <div class="backdrop">
      <section class="dialog" role="dialog" aria-modal="true" aria-labelledby="unlock-title" aria-describedby="unlock-description">
        <div class="ambient"></div>
        <div class="eyebrow"><span class="sparkle">✦</span> Achievement unlocked <span class="sparkle">✦</span></div>
        <div class="stage" aria-hidden="true">
          <div class="rays"></div><div class="halo"></div>${particles}
          <img class="medal" src="assets/${id}.png" alt="" width="225" height="225">
          <div class="medalShadow"></div>
        </div>
        <p class="tag">New badge earned</p>
        <h2 class="title" id="unlock-title">${escapeHtml(name)}</h2>
        <p class="description" id="unlock-description">${escapeHtml(desc)}</p>
        <button class="button" type="button" id="dismiss">Continue <span aria-hidden="true">→</span></button>
        <p class="footer">Your achievements are saved in My Badges</p>
      </section>
    </div>`;
  document.getElementById('dismiss').focus({preventScroll:true});
  document.getElementById('dismiss').addEventListener('click', closeModal);
  modalRoot.querySelector('.backdrop').addEventListener('mousedown', (event) => {
    if (event.target === event.currentTarget) closeModal();
  });
  activeCloseHandler = (event) => {
    if (event.key === 'Escape') closeModal();
    else if (event.key === 'Tab') { event.preventDefault(); document.getElementById('dismiss').focus(); }
  };
  document.addEventListener('keydown', activeCloseHandler);
}
function closeModal() {
  if (activeCloseHandler) document.removeEventListener('keydown', activeCloseHandler);
  activeCloseHandler = null;
  modalRoot.innerHTML = '';
  previousFocus?.focus?.();
}

badges.forEach(([id, name, desc])=>{
  const button = document.createElement('button');
  button.type = 'button'; button.className='badge-card';
  button.innerHTML = `<img src="assets/${id}.png" alt=""><b>${escapeHtml(name)}</b><span>${escapeHtml(desc)}</span>`;
  button.addEventListener('click',()=>openBadge(id));
  gallery.appendChild(button);
});
document.getElementById('first-unlock').addEventListener('click',()=>openBadge('first_step'));
document.getElementById('checkin').addEventListener('click',()=>{
  if (hasCheckedIn) {
    feedback.textContent='Already checked in for this Salat — no second credit or badge.';
    return;
  }
  hasCheckedIn=true;
  feedback.textContent='Check-in accepted. One attendance recorded, First Step earned.';
  openBadge('first_step');
});
document.getElementById('reset').addEventListener('click',()=>{
  hasCheckedIn=false;
  feedback.textContent='Demo reset. The next check-in will be treated as a first check-in.';
});
