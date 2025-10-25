document.getElementById('loginForm').addEventListener('submit', function(e){
  e.preventDefault();
  const u = document.getElementById('username').value.trim();
  const p = document.getElementById('password').value.trim();
  const msg = document.getElementById('message');
  if(!u || !p){ msg.textContent='Enter username and password'; msg.style.color='salmon'; return }
  // Simple client-side demo: accept user "admin" pass "secret"
  if(u==='tulasi' && p==='tarun'){
    // redirect to search page
    window.location.href = 'search.html';
  }
  else{ msg.textContent='Invalid credentials'; msg.style.color='yellow' }
});
