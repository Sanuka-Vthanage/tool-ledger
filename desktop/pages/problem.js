const params = new URLSearchParams(location.search);
for (const id of ["message", "log"]) document.getElementById(id).textContent = params.get(id);
