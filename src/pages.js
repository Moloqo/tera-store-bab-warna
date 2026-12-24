// Halaman toko dan admin. Dunia visual Bab warna dari POC 3 yang oke tuan:
// zamrud beranda, biru katalog, amber cart teks tinta, tinta checkout,
// magenta tracking, zamrud gacha. Admin rute terpisah, tanpa pintu dari toko.

const CSS = `
:root{--radius:22px}
*{box-sizing:border-box}
html{scroll-behavior:smooth}
body{margin:0;font-family:"Helvetica Neue",Arial,system-ui,sans-serif;line-height:1.5;background:#fff;color:#14161c}
button,input,select,textarea{font:inherit}
button{cursor:pointer}
header.bar{position:sticky;top:0;z-index:20;display:flex;flex-wrap:wrap;gap:10px;align-items:center;justify-content:space-between;padding:14px 16px;background:#005c46;color:#fff}
.brand{font-weight:800;font-size:1.15rem;letter-spacing:-.02em}
nav{display:flex;flex-wrap:wrap;gap:8px}
nav a,nav button{border:1.5px solid currentColor;background:transparent;color:inherit;border-radius:999px;padding:12px 16px;min-height:44px;display:inline-flex;align-items:center;font-weight:700;text-decoration:none}
.cartbtn{background:#14161c;color:#fff;border-color:transparent}
section{padding:40px max(16px,6vw) 30px;color:#fff;position:relative;scroll-margin-top:84px}
#beranda{background:#005c46;padding-top:18px}
#katalog{background:#2447e0}
#keranjang{background:#f2a007;color:#14161c}
#checkout{background:#14161c}
#tracking{background:#a30f54}
#gacha{background:#005c46}
h1{font-size:clamp(2.4rem,9vw,4.6rem);line-height:.96;letter-spacing:-.035em;margin:8px 0 14px}
h2{font-size:clamp(1.7rem,6vw,2.8rem);line-height:1.02;letter-spacing:-.025em;margin:6px 0 12px}
h3{margin:0 0 8px}
p{max-width:44rem}
.kicker{font-size:.9rem;font-weight:700;opacity:1;margin:0}
.lede{font-size:1.08rem;max-width:40rem}
.price{font-size:clamp(1.8rem,6vw,2.6rem);font-weight:800;letter-spacing:-.02em}
.buy{border:0;border-radius:999px;padding:14px 24px;font-weight:800;background:#f2a007;color:#14161c;font-size:1.02rem}
#keranjang .buy{background:#14161c;color:#fff}
.ghost{border:1.5px solid currentColor;background:transparent;color:inherit;border-radius:999px;padding:12px 20px;font-weight:700}
.row{display:flex;flex-wrap:wrap;gap:12px;align-items:center}
.maps{display:flex;flex-wrap:wrap;gap:10px;margin:20px 0 4px}
.maps button{border:1.5px solid currentColor;background:transparent;color:inherit;border-radius:16px;padding:14px 16px;min-height:48px;font-weight:800;text-align:left;overflow-wrap:anywhere}
.maps button[aria-pressed="true"]{background:#14161c;color:#fff;border-color:transparent}
.honest{border:1.5px dashed currentColor;border-radius:18px;padding:14px 16px;margin:20px 0;max-width:46rem}
.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:14px;margin:18px 0}
.card{background:rgba(255,255,255,.16);color:#fff;border-radius:var(--radius);padding:18px;display:flex;flex-direction:column;gap:10px;justify-content:space-between;min-height:190px;border:1px solid rgba(255,255,255,.35)}
.slot{font-weight:800;font-size:1.12rem;line-height:1.2}
.tag{font-size:.85rem;font-weight:700;opacity:1}
.card .price{font-size:1.35rem}
.card button{border:0;border-radius:999px;padding:12px 18px;min-height:44px;font-weight:800;background:#14161c;color:#fff;align-self:flex-start}
.card button[disabled]{cursor:not-allowed;background:#3c4048;color:#fff}
.card .detail{background:transparent;color:inherit;border:1.5px solid currentColor}
.panel{background:rgba(255,255,255,.16);color:inherit;border-radius:28px;padding:22px;margin:18px 0;border:1px solid rgba(255,255,255,.35)}
#keranjang .panel{background:rgba(255,255,255,.55);border-color:rgba(20,22,28,.2)}
.line{display:flex;flex-wrap:wrap;justify-content:space-between;gap:10px;padding:10px 0;border-top:1px solid rgba(128,128,128,.45)}
.qty{display:inline-flex;gap:8px;align-items:center}
.qty button{width:44px;height:44px;flex:none;border-radius:50%;border:1.5px solid currentColor;background:transparent;color:inherit;font-weight:800}
.remove{border:0;background:transparent;color:inherit;font-weight:700;text-decoration:underline;min-height:44px;padding:10px 8px}
label{font-weight:700;display:block;margin:14px 0 6px}
input[type="text"],input[type="password"],input[type="number"]{width:100%;max-width:30rem;padding:13px 15px;border-radius:14px;border:1.5px solid rgba(0,0,0,.4);background:#fff;color:#14161c}
input[type="file"]{max-width:100%;min-height:48px;padding:12px 0;overflow-wrap:anywhere}
input[type="checkbox"]{width:22px;height:22px;flex:none}
h1,h2,h3,.slot,.card,.panel,.line,.tokenbox,th,td{overflow-wrap:anywhere}
button:disabled{opacity:.65;cursor:not-allowed}
.msg{font-weight:700;margin:12px 0;min-height:1.5em}
.err{color:#8f1d16;background:#ffffff;font-weight:800;border-radius:12px;padding:8px 12px}
.ok{color:#ffffff;background:#14161c;font-weight:800;border-radius:12px;padding:8px 12px}
.msg:empty{padding:0;background:transparent}
.qris{border:2px dashed currentColor;border-radius:20px;padding:20px;text-align:center;max-width:22rem;margin:16px 0}
.qris .box{width:150px;height:150px;margin:12px auto;border-radius:16px;background:repeating-conic-gradient(#14161c 0 25%,#fff 0 50%) 0 0/34px 34px;border:8px solid #fff;outline:1.5px solid rgba(0,0,0,.3)}
.steps{list-style:none;padding:0;margin:16px 0;display:grid;gap:10px}
.steps li{border:1.5px solid rgba(255,255,255,.55);border-radius:16px;padding:12px 16px;opacity:1}
.steps li.now{opacity:1;border-color:#fff;font-weight:800;background:rgba(255,255,255,.16)}
.steps li.done{opacity:1}
dialog{border:0;border-radius:26px;padding:26px;max-width:min(92vw,520px);width:100%;color:#14161c}
dialog::backdrop{background:rgba(10,10,20,.55)}
.avatar{width:64px;height:64px;border-radius:50%;background:#f2a007;color:#14161c;display:flex;align-items:center;justify-content:center;font-weight:800;font-size:1.4rem;flex:none}
footer{padding:30px max(16px,6vw);background:#14161c;color:#fff}
.wheel span{background:#14161c;color:#fff;border-radius:999px;padding:10px 16px}.wheel{width:190px;height:190px;border-radius:50%;margin:18px 0;display:flex;align-items:center;justify-content:center;text-align:center;font-weight:800;padding:20px;background:conic-gradient(#14161c 0 80%,#a30f54 80% 95%,#f2a007 95% 100%);color:#fff;transition:transform 1.2s cubic-bezier(.2,.8,.25,1)}
.tokenbox{word-break:break-all;background:rgba(255,255,255,.16);border:1.5px dashed currentColor;border-radius:16px;padding:14px 16px;max-width:46rem}
@media (max-width:760px), (max-aspect-ratio:4/5){
  section{padding:34px 18px 26px}
  .grid{grid-template-columns:repeat(auto-fit,minmax(140px,1fr))}
  .buy,.ghost{min-height:48px}
}
@media (prefers-color-scheme:dark){
  body{background:#101216;color:#f2f3f5}
  dialog{background:#1b1e24;color:#f2f3f5}
  input[type="text"],input[type="password"],input[type="number"]{background:#1b1e24;color:#f2f3f5;border-color:rgba(255,255,255,.45)}
}
@media (prefers-reduced-motion:reduce){html{scroll-behavior:auto}*{transition:none!important;animation:none!important}}
`;

export function storePage() {
  return `<!doctype html>
<html lang="id">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>TERA STORE, staging demo Bab warna</title>
<style>${CSS}</style>
</head>
<body>
<header class="bar">
  <span class="brand">TERA STORE</span>
  <nav>
    <a href="/katalog">Katalog</a>
    <a href="/gacha">Gacha harian</a>
    <a href="/lacak">Tracking</a>
    <a href="/keranjang" class="cartbtn">Cart (<span id="cartCount">0</span>)</a>
  </nav>
</header>
<main>
<section id="beranda">
  <p class="kicker">Staging demo, Bab warna</p>
  <h1>Tiap map, satu bab warna.</h1>
  <p class="lede">Item Roblox per map, tanpa ribet. Pilih item, bayar QRIS sesuai nominal, lalu lacak pesananmu sampai terkirim.</p>
  <p class="tag" id="featuredName">Memuat item unggulan demo</p>
  <p class="price" id="featuredPrice"></p>
  <div class="row">
    <button type="button" class="buy" id="featuredAdd">Beli item unggulan</button>
    <a class="ghost" href="/katalog" style="text-decoration:none">Lihat katalog</a>
  </div>
  <div class="maps" role="group" aria-label="Pilih map demo" id="mapButtons"></div>
  <p class="honest">Jujur soal prosesnya: pembayaran QRIS diverifikasi admin secara manual, lalu item dikirim manual ke username Roblox kamu. Ini staging demo, semua item dan harga demo, QRIS contoh tidak bisa dibayar.</p>
</section>

<section id="katalog">
  <p class="kicker">Katalog per map</p>
  <h2>Pilih itemnya, masukkan cart.</h2>
  <p>Nama map, nama item, harga, dan stok di bawah ini demo dari server staging. Aset item asli belum ada, jadi slotnya ditulis apa adanya.</p>
  <div class="grid" id="catalog"></div>
  <p class="msg" id="catalogMsg" role="status"></p>
</section>

<section id="keranjang">
  <p class="kicker">Cart multi-item</p>
  <h2>Cart kamu.</h2>
  <div class="panel">
    <div id="cartList"></div>
    <div class="line"><span>Subtotal demo</span><strong id="cartSubtotal">Rp0</strong></div>
    <p>Harga dan stok dicek ulang di server saat checkout, jadi cart lama tidak bisa mengunci harga basi.</p>
    <p class="msg" id="cartMsg" role="status"></p>
    <a class="buy" href="/checkout" style="text-decoration:none;display:inline-block">Lanjut checkout</a>
  </div>
</section>

<section id="checkout">
  <p class="kicker">Checkout</p>
  <h2>Bayar QRIS, diverifikasi admin.</h2>
  <div class="panel">
    <h3>Aturan batal dan refund, dibaca sebelum bayar</h3>
    <p>Demo aturan bertahap: sebelum bukti bayar terverifikasi, pesanan bisa dibatalkan dan stok dilepas. Sesudah terverifikasi tapi sebelum item terkirim, refund diajukan ke admin dan diproses manual. Sesudah item terkirim ke username yang kamu tulis, pesanan selesai. Angka dan syarat final menunggu keputusan tuan, jadi bagian ini demo terlabeli.</p>
    <label for="username">Username Roblox, hanya diisi di checkout</label>
    <input type="text" id="username" autocomplete="off" placeholder="Tulis username Roblox kamu">
    <div class="row" style="margin-top:14px">
      <div class="avatar" id="avatarDemo" aria-hidden="true">?</div>
      <p id="usernameConfirm">Inisial demo akan muncul di sini untuk kamu cek sebelum bayar. Username terkunci di pesanan dan kami tidak pernah minta password Roblox.</p>
    </div>
    <label for="voucher">Voucher, satu saja per pesanan</label>
    <input type="text" id="voucher" autocomplete="off" placeholder="Kode voucher demo, contoh HEMATDEMO">
    <div class="row"><button type="button" class="ghost" id="voucherPreviewBtn">Pratinjau voucher demo</button></div>
    <p class="msg" id="voucherMsg" role="status"></p>
    <div class="line"><span>Subtotal demo</span><strong id="coSubtotal">Rp0</strong></div>
    <p class="msg" id="checkoutMsg" role="status"></p>
    <button type="button" class="buy" id="createOrder">Buat pesanan dan reservasi stok</button>
    <div id="payment" hidden>
      <div class="qris">
        <strong>QRIS contoh demo</strong>
        <div class="box" aria-hidden="true"></div>
        <p>Tidak bisa dibayar. Ini pratinjau tampilan saja.</p>
      </div>
      <div class="line"><span>Kode pesanan demo</span><strong id="orderCode"></strong></div>
      <div class="line"><span>Potongan voucher demo</span><strong id="orderDiscount"></strong></div>
      <div class="line"><span>Total bayar nominal unik demo</span><strong id="orderTotal"></strong></div>
      <div class="line"><span>Sisa waktu bayar</span><strong id="orderTimer">30:00</strong></div>
      <p>Stok tereservasi selama batas bayar 30 menit. Nominal uniknya maksimal tambah Rp50 dari total, supaya admin bisa mencocokkan pembayaranmu.</p>
      <div class="row"><button type="button" class="ghost" id="copyNominal">Salin nominal demo</button></div>
      <p class="msg" id="copyMsg" role="status"></p>
      <p>Simpan token tracking demo ini, token ini kunci cek pesananmu tanpa akun:</p>
      <p class="tokenbox" id="trackingToken"></p>
      <label for="proof">Upload bukti bayar</label>
      <input type="file" id="proof" accept="image/png,image/jpeg,image/webp">
      <p class="tag" id="proofFileInfo">Pilih gambar PNG, JPG, atau WebP, maksimal 2 MB demo.</p>
      <div class="row"><button type="button" class="buy" id="uploadProof">Kirim bukti demo</button></div>
      <p class="msg" id="proofMsg" role="status"></p>
    </div>
  </div>
</section>

<section id="tracking">
  <p class="kicker">Tracking tanpa akun</p>
  <h2>Cek pesananmu.</h2>
  <div class="panel">
    <label for="trackToken">Token tracking demo</label>
    <div class="row">
      <input type="text" id="trackToken" autocomplete="off" placeholder="Tempel token dari halaman checkout">
      <button type="button" class="ghost" id="trackBtn">Cek tracking</button>
    </div>
    <p class="msg" id="trackMsg" role="status"></p>
    <p id="queueInfo">Antre kirim FIFO: pesanan yang terverifikasi lebih dulu, dikirim lebih dulu. Posisi antre demo muncul setelah pembayaran terverifikasi.</p>
    <ol class="steps" id="steps">
      <li data-state="awaiting_payment">Pesanan dibuat, stok tereservasi, menunggu pembayaran QRIS</li>
      <li data-state="awaiting_verification">Bukti terkirim, menunggu verifikasi admin, belum lunas</li>
      <li data-state="verified_queued">Terverifikasi, masuk antre kirim FIFO</li>
      <li data-state="delivered">Item terkirim manual ke username Roblox</li>
    </ol>
    <p id="trackDetail"></p>
  </div>
</section>

<section id="gacha">
  <p class="kicker">Gacha harian</p>
  <h2>Putar sekali, hadiahnya voucher.</h2>
  <div class="panel">
    <p>Hadiah gacha hanya voucher demo, tier peluang 80, 15, dan 5 ditentukan server. Nilai voucher demo bisa diubah admin dan belum angka asli.</p>
    <div class="wheel" id="wheel"><span>Gacha demo 80 / 15 / 5</span></div>
    <label for="gachaUser">Username Roblox untuk klaim</label>
    <input type="text" id="gachaUser" autocomplete="off" placeholder="Tulis username Roblox kamu">
    <p>Batas klaimnya hybrid: satu klaim per username Roblox dan per device per hari, plus batas per jaringan, tanpa login pembeli. Ganti username saja tidak cukup, device dan jaringan yang sama tetap terhitung.</p>
    <button type="button" class="buy" id="spin">Putar gacha demo</button>
    <p class="msg" id="gachaMsg" role="status"></p>
  </div>
</section>
</main>
<footer>
  <p>TERA STORE, staging demo Bab warna. Semua item, harga, voucher, dan nominal di halaman ini demo. Belum live, QRIS contoh tidak bisa dibayar.</p>
</footer>
<dialog id="detailDialog" aria-labelledby="detailName">
  <p class="tag" id="detailMap"></p>
  <h3 id="detailName"></h3>
  <p id="detailDesc"></p>
  <p class="price" id="detailPrice"></p>
  <p id="detailStock"></p>
  <div class="row">
    <button type="button" class="buy" id="detailAdd">Tambah ke cart</button>
    <button type="button" class="ghost" id="detailClose">Tutup</button>
  </div>
</dialog>
<script>
let ITEMS=[], filterMap="Semua", detailId=null, order=null, trackingToken=null, timerId=null, serverOffset=0, catalogLoaded=false;
const serverNow=()=>Date.now()+serverOffset;
const esc=v=>String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
function loadCart(){try{const raw=JSON.parse(localStorage.getItem("teraCartDemo")||"[]");if(!Array.isArray(raw))return new Map();return new Map(raw.filter(e=>Array.isArray(e)&&typeof e[0]==="string"&&Number.isInteger(e[1])&&e[1]>0&&e[1]<=99))}catch(e){return new Map()}}
const cart=loadCart();
let idemKey=null;
function checkoutKey(){if(!idemKey)idemKey="ck-"+[...crypto.getRandomValues(new Uint8Array(16))].map(b=>b.toString(16).padStart(2,"0")).join("");return idemKey}
const $=id=>document.getElementById(id);
const money=n=>"Rp"+Number(n).toLocaleString("id-ID");
const item=id=>ITEMS.find(i=>i.id===id);
function saveCart(){try{localStorage.setItem("teraCartDemo",JSON.stringify([...cart]))}catch(e){const m=$("cartMsg");if(m){m.textContent="Cart demo tidak bisa disimpan di perangkat ini, cart tetap jalan selama halaman terbuka.";m.className="msg err"}}}
function subtotal(){let s=0;cart.forEach((q,id)=>{const i=item(id);if(i)s+=i.price*q});return s}
function cartQty(){let s=0;cart.forEach((q,id)=>{if(!catalogLoaded||item(id))s+=q});return s}
async function api(path,opts){
  const res=await fetch(path,opts);
  const data=await res.json().catch(()=>({}));
  if(!res.ok)throw new Error(data.message||"Ada yang gagal demo, coba lagi ya.");
  return data;
}
async function loadCatalog(){
  try{
    const data=await api("/api/catalog");
    if(data.serverNow)serverOffset=data.serverNow-Date.now();
    ITEMS=data.items;catalogLoaded=true;
    const maps=["Semua",...new Set(ITEMS.map(i=>i.map))];
    $("mapButtons").innerHTML=maps.map(m=>'<button type="button" data-map="'+esc(m)+'" aria-pressed="'+(m===filterMap)+'">'+esc(m==="Semua"?"Semua map demo":m+" demo")+"</button>").join("");
    document.querySelectorAll("[data-map]").forEach(b=>b.addEventListener("click",()=>{
      filterMap=b.dataset.map;loadCatalog();
      document.getElementById("katalog").scrollIntoView({behavior:"smooth"});
    }));
    const f=ITEMS.find(i=>i.availability!=="habis")||ITEMS[0];
    if(f){$("featuredName").textContent=f.name+", "+f.map+" demo";$("featuredPrice").textContent=money(f.price)+" demo";$("featuredAdd").disabled=f.availability==="habis";$("featuredAdd").textContent=f.availability==="habis"?"Stok unggulan habis demo":"Beli item unggulan";$("featuredAdd").onclick=()=>addToCart(f.id)}
    else{$("featuredName").textContent="Katalog demo masih kosong, belum ada item yang bisa dibeli.";$("featuredPrice").textContent="";$("featuredAdd").disabled=true;$("featuredAdd").textContent="Katalog demo kosong"}
    renderCatalog();renderCart();
  }catch(e){
    catalogLoaded=false;
    // Katalog gagal bukan halaman mati: cart tetap bisa dilihat dan
    // dibersihkan, hero tetap menjelaskan, ada tombol coba lagi.
    $("featuredName").textContent="Katalog demo gagal dimuat, coba lagi ya.";
    $("featuredPrice").textContent="";
    $("featuredAdd").textContent="Coba muat katalog lagi";
    $("featuredAdd").onclick=()=>loadCatalog();
    $("catalog").innerHTML="<p>Katalog demo belum bisa dimuat. Cart kamu tetap tersimpan dan bisa dibersihkan di bawah.</p>";
    $("catalogMsg").textContent=e.message;$("catalogMsg").className="msg err";
    renderCart();
  }
}
function renderCatalog(){
  const box=$("catalog");box.innerHTML="";
  const shown=ITEMS.filter(i=>filterMap==="Semua"||i.map===filterMap);
  if(shown.length===0){box.innerHTML="<p>Katalog demo untuk map ini masih kosong.</p>";return}
  shown.forEach(i=>{
    const d=document.createElement("article");d.className="card";
    const habis=i.availability==="habis";
    d.innerHTML="<div><p class='tag'>"+esc(i.map)+" demo, slot aset item asli menyusul</p><p class='slot'>"+esc(i.name)+"</p><p class='tag'>"+(habis?"Stok habis demo":i.availability==="sedikit"?"Stok demo tinggal sedikit":"Stok demo tersedia")+(i.flashSale?" , flash sale demo sampai waktu selesai":"")+"</p></div><div><p class='price'>"+money(i.price)+" demo</p>"+(i.flashSale?"<p class='tag'>Harga normal demo "+money(i.normalPrice)+"</p>":"")+"<div class='row'><button type='button' data-add='"+esc(i.id)+"' "+(habis?"disabled":"")+">"+(habis?"Stok habis":"Tambah")+"</button><button type='button' class='detail' data-detail='"+esc(i.id)+"'>Detail</button></div></div>";
    box.appendChild(d);
  });
  box.querySelectorAll("[data-add]").forEach(b=>b.addEventListener("click",()=>addToCart(b.dataset.add)));
  box.querySelectorAll("[data-detail]").forEach(b=>b.addEventListener("click",()=>openDetail(b.dataset.detail)));
}
function renderCart(){
  $("cartCount").textContent=cartQty();
  const box=$("cartList");box.innerHTML="";
  if(cart.size===0)box.innerHTML="<p>Cart masih kosong demo. Tambah item dari katalog dulu ya.</p>";
  cart.forEach((q,id)=>{
    const i=item(id);const d=document.createElement("div");d.className="line";
    if(!i){d.innerHTML="<span><strong>Item demo sudah tidak tersedia</strong><br>Hapus dari cart ya.</span><button type='button' class='remove' data-del='"+esc(id)+"'>Hapus</button>";box.appendChild(d);return}
    d.innerHTML="<span><strong>"+esc(i.name)+"</strong><br>"+money(i.price)+" demo</span><span class='qty'><button type='button' aria-label='Kurangi' data-dec='"+esc(id)+"'>-</button><strong>"+q+"</strong><button type='button' aria-label='Tambah' data-inc='"+esc(id)+"'>+</button></span><strong>"+money(i.price*q)+"</strong><button type='button' class='remove' data-del='"+esc(id)+"'>Hapus</button>";
    box.appendChild(d);
  });
  box.querySelectorAll("[data-inc]").forEach(b=>b.addEventListener("click",()=>addToCart(b.dataset.inc)));
  box.querySelectorAll("[data-dec]").forEach(b=>b.addEventListener("click",()=>{
    const q=cart.get(b.dataset.dec)-1;if(q<=0)cart.delete(b.dataset.dec);else cart.set(b.dataset.dec,q);saveCart();renderCart();
  }));
  box.querySelectorAll("[data-del]").forEach(b=>b.addEventListener("click",()=>{cart.delete(b.dataset.del);saveCart();renderCart()}));
  $("cartSubtotal").textContent=money(subtotal());
  $("coSubtotal").textContent=money(subtotal());
}
function addToCart(id){
  const i=item(id),q=cart.get(id)||0;
  if(!i||i.availability==="habis"||q>=99){$("cartMsg").textContent="Stok demo item itu sudah habis di cart kamu.";$("cartMsg").className="msg err";return}
  cart.set(id,q+1);saveCart();renderCart();
  $("cartMsg").textContent=i.name+" masuk cart demo.";$("cartMsg").className="msg ok";
}
function openDetail(id){
  const i=item(id);detailId=id;
  $("detailMap").textContent=i.map+" demo";
  $("detailName").textContent=i.name;
  $("detailDesc").textContent="Detail item demo. Foto atau render item asli belum ada, deskripsi asli menunggu data tuan.";
  $("detailPrice").textContent=money(i.price)+" demo";
  $("detailStock").textContent=i.availability==="habis"?"Stok habis demo, belum bisa ditambah.":i.availability==="sedikit"?"Stok demo tinggal sedikit.":"Stok demo tersedia.";
  $("detailAdd").disabled=i.availability==="habis";
  const dlg=$("detailDialog");if(dlg.showModal)dlg.showModal();else dlg.setAttribute("open","");
}
$("detailClose").addEventListener("click",()=>$("detailDialog").close());
$("detailAdd").addEventListener("click",()=>{if(detailId)addToCart(detailId);$("detailDialog").close()});
$("username").addEventListener("input",e=>{
  const v=e.target.value.trim();
  $("avatarDemo").textContent=v?v[0].toUpperCase():"?";
  $("usernameConfirm").textContent=v?("Cek lagi ya, item demo akan dikirim manual ke username terkunci: "+v+". Inisial di samping ini contoh demo. Kami tidak pernah minta password Roblox."):"Inisial demo akan muncul di sini untuk kamu cek sebelum bayar. Username terkunci di pesanan dan kami tidak pernah minta password Roblox.";
});
function setStep(state){
  const orderStates=["awaiting_payment","awaiting_verification","verified_queued","delivered"];
  const idx=orderStates.indexOf(state);
  document.querySelectorAll("#steps li").forEach(li=>{
    const s=orderStates.indexOf(li.dataset.state);
    li.className=idx>=0&&s<idx?"done":(s===idx?"now":"");
  });
}
$("voucherPreviewBtn").addEventListener("click",()=>{
  const code=$("voucher").value.trim().toUpperCase();const m=$("voucherMsg");
  // Pratinjau hanya ringkasan sisi pembeli. Server tidak membuka status
  // kode voucher sebelum checkout, supaya respons tidak jadi oracle.
  if(!code){m.textContent="Belum ada kode voucher demo yang ditulis. Subtotal demo kamu "+money(subtotal())+".";m.className="msg err";return}
  m.textContent="Pratinjau demo: kode "+code+" akan dicek server saat checkout untuk subtotal "+money(subtotal())+". Potongan final dan sah tidaknya kode ditentukan server, satu voucher saja per pesanan.";m.className="msg ok";
});
$("createOrder").addEventListener("click",async()=>{
  const btn=$("createOrder");if(btn.disabled)return;btn.disabled=true;
  const m=$("checkoutMsg");m.textContent="";m.className="msg";
  if(ITEMS.length===0){m.textContent="Katalog demo belum termuat, muat ulang katalog dulu sebelum checkout ya.";m.className="msg err";btn.disabled=false;return}
  const stale=[...cart.keys()].filter(id=>!item(id));
  if(stale.length){stale.forEach(id=>cart.delete(id));saveCart();renderCart();m.textContent="Item demo yang sudah tidak tersedia dibersihkan dari cart. Cek cart lagi lalu checkout ya.";m.className="msg err";btn.disabled=false;return}
  try{
    const data=await api("/api/checkout",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({
      items:[...cart].map(([id,qty])=>({id,qty})),
      username:$("username").value,
      voucherCodes:$("voucher").value.trim()?[$("voucher").value.trim()]:[],
      idempotencyKey:checkoutKey()
    })});
    order=data.order;if(data.trackingToken)trackingToken=data.trackingToken;if(data.serverNow)serverOffset=data.serverNow-Date.now();
    $("payment").hidden=false;
    $("orderCode").textContent=order.code+" demo";
    $("orderDiscount").textContent="-"+money(order.discount)+" demo";
    $("orderTotal").textContent=money(order.total)+" demo";
    $("trackingToken").textContent=trackingToken||"Token tracking demo hanya diterbitkan sekali pada checkout pertama dan tidak diterbitkan ulang. Pakai token dari percobaan pertama ya.";
    if(trackingToken)$("trackToken").value=trackingToken;
    m.textContent=data.idempotentReplay?"Pesanan demo ini sudah dibuat sebelumnya, tidak ada pesanan dobel dan token tracking tidak diterbitkan ulang.":"Pesanan demo dibuat, stok tereservasi 30 menit. Bayar persis nominal uniknya ya.";m.className="msg ok";
    setStep(order.state);
    cart.clear();saveCart();idemKey=null;loadCatalog();
    clearInterval(timerId);
    const tick=()=>{
      const left=Math.max(0,order.expiresAt-serverNow());
      const mm=String(Math.floor(left/60000)).padStart(2,"0"),ss=String(Math.floor(left%60000/1000)).padStart(2,"0");
      $("orderTimer").textContent=mm+":"+ss;
      if(left<=0){clearInterval(timerId);$("proofMsg").textContent="Batas bayar demo lewat. Pesanan kedaluwarsa, stok dan nominal unik dilepas.";$("proofMsg").className="msg err"}
    };
    tick();timerId=setInterval(tick,1000);
  }catch(e){m.textContent=e.message;m.className="msg err"}finally{btn.disabled=false}
});
$("copyNominal").addEventListener("click",async()=>{
  if(!order)return;
  try{await navigator.clipboard.writeText(String(order.total));$("copyMsg").textContent="Nominal demo tersalin: "+money(order.total)+".";$("copyMsg").className="msg ok"}
  catch(e){$("copyMsg").textContent="Salin manual nominal demo ini: "+money(order.total)+".";$("copyMsg").className="msg err"}
});
$("proof").addEventListener("change",e=>{
  const f=e.target.files[0];const info=$("proofFileInfo");
  if(!f){info.textContent="Pilih gambar PNG, JPG, atau WebP, maksimal 2 MB demo.";return}
  const okType=["image/png","image/jpeg","image/webp"].includes(f.type);
  info.textContent=f.name+", "+Math.max(1,Math.round(f.size/1024))+" KB demo"+(okType&&f.size<=2*1024*1024?", siap dikirim.":", tidak sah. Pakai PNG, JPG, atau WebP maksimal 2 MB demo.");
});
$("uploadProof").addEventListener("click",async()=>{
  const btn=$("uploadProof");if(btn.disabled)return;btn.disabled=true;
  const m=$("proofMsg");const f=$("proof").files[0];
  if(!trackingToken){m.textContent="Buat pesanan demo dulu ya.";m.className="msg err";btn.disabled=false;return}
  if(!f){m.textContent="Belum ada file bukti yang dipilih demo. Pilih gambar bukti bayar dulu.";m.className="msg err";btn.disabled=false;return}
  if(!["image/png","image/jpeg","image/webp"].includes(f.type)||f.size>2*1024*1024){m.textContent="File bukti demo harus PNG, JPG, atau WebP dan maksimal 2 MB.";m.className="msg err";btn.disabled=false;return}
  const form=new FormData();form.append("proof",f);form.append("trackingToken",trackingToken);
  try{
    const data=await api("/api/proof",{method:"POST",body:form});
    setStep(data.order.state);
    m.textContent="Bukti demo terkirim. Statusnya menunggu verifikasi admin, belum lunas dan belum terkirim.";m.className="msg ok";
  }catch(e){m.textContent=e.message;m.className="msg err"}finally{btn.disabled=false}
});
$("trackBtn").addEventListener("click",async()=>{
  const m=$("trackMsg");
  try{
    const data=await api("/api/tracking",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({token:$("trackToken").value.trim()})});
    setStep(data.order.state);
    m.textContent="Ketemu demo. Status pesananmu: "+data.order.stateLabel+".";m.className="msg ok";
    $("trackDetail").textContent="Pesanan "+data.order.code+" demo untuk username "+data.order.username+", total "+money(data.order.total)+" demo.";
    if(data.order.serverNow)serverOffset=data.order.serverNow-Date.now();
    if(data.order.queuePosition)$("queueInfo").textContent="Posisi antre kirim FIFO demo kamu nomor "+data.order.queuePosition+" dari "+data.order.queueLength+". Yang terverifikasi lebih dulu dikirim lebih dulu.";
    else $("queueInfo").textContent="Antre kirim FIFO: pesanan yang terverifikasi lebih dulu, dikirim lebih dulu. Posisi antre demo muncul setelah pembayaran terverifikasi.";
  }catch(e){m.textContent=e.message;m.className="msg err";setStep("");$("queueInfo").textContent="Antre kirim FIFO: pesanan yang terverifikasi lebih dulu, dikirim lebih dulu. Posisi antre demo muncul setelah pembayaran terverifikasi.";$("trackDetail").textContent=""}
});
$("spin").addEventListener("click",async()=>{
  const btn=$("spin");if(btn.disabled)return;btn.disabled=true;
  const m=$("gachaMsg");
  try{
    const data=await api("/api/gacha",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({username:$("gachaUser").value})});
    $("wheel").style.transform="rotate("+(720+Math.floor(Math.random()*360))+"deg)";
    m.textContent="Dapat tier "+data.tier+" demo, voucher "+money(data.amount)+" demo. Kode klaim demo "+data.code+" untuk username itu. Nilai voucher final menunggu angka tuan.";m.className="msg ok";
    $("voucher").value=data.code;
  }catch(e){m.textContent=e.message;m.className="msg err"}finally{btn.disabled=false}
});
loadCatalog();
const pathSection={"/katalog":"katalog","/keranjang":"keranjang","/checkout":"checkout","/lacak":"tracking","/gacha":"gacha"}[location.pathname];
if(pathSection)setTimeout(()=>document.getElementById(pathSection).scrollIntoView(),50);
</script>
</body>
</html>`;
}

export function adminPage(stagingEnabled = false) {
  return `<!doctype html>
<html lang="id">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Admin TERA STORE, staging demo</title>
<style>${CSS}
body{background:#f4f6f3}
.adminwrap{max-width:980px;margin:0 auto;padding:24px 16px 64px}
.adminwrap section{background:#fff;color:#14161c;border-radius:28px;margin:18px 0;padding:26px;border:1px solid rgba(20,22,28,.12)}
.adminwrap .panel{background:#f4f6f3;border-color:rgba(20,22,28,.15)}
.adminwrap .err{color:#8f1d16;background:#ffffff}
.adminwrap .ok{color:#005c3f;background:#e2f2e8}
@media (prefers-color-scheme:dark){
  body{background:#101216}
  .adminwrap section{background:#1b1e24;color:#f2f3f5;border-color:rgba(255,255,255,.18)}
  .adminwrap .panel{background:#23262e;border-color:rgba(255,255,255,.18)}
  .adminwrap .ok{color:#0b3d2a;background:#bfe8d2}
  .adminwrap .err{color:#7a1710;background:#ffd9d4}
  th,td{border-top-color:rgba(255,255,255,.2)}
}
table{width:100%;border-collapse:collapse}
th,td{text-align:left;padding:10px 8px;border-top:1px solid rgba(20,22,28,.15);vertical-align:top}
.check{display:grid;gap:8px;margin:12px 0}
.check label{margin:0;font-weight:600}
.small{font-size:.9rem;opacity:1}
</style>
</head>
<body>
<header class="bar"><span class="brand">TERA STORE admin demo</span><nav><button type="button" id="logoutBtn" hidden>Keluar</button></nav></header>
<div class="adminwrap">
<section id="loginBox">
  <p class="kicker">Admin terpisah, staging demo</p>
  <h2>Masuk admin demo.</h2>
  <p>Halaman ini rute terpisah dan tidak ditautkan dari toko. Password staging demo diatur lewat variabel lingkungan dan tidak ada nilai bawaan.</p>
  <label for="password">Password admin demo</label>
  <input type="password" id="password" autocomplete="current-password">
  <div class="row" style="margin-top:14px"><button type="button" class="buy" id="loginBtn">Masuk demo</button></div>
  <p class="msg" id="loginMsg" role="status"></p>
</section>

<div id="adminMain" hidden>
<section>
  <p class="kicker">Pesanan demo</p>
  <h2>Verifikasi dan antre kirim.</h2>
  <p>Verifikasi wajib checklist tiga cocok: nominal unik, transaksi masuk asli, dan username. Antre kirim FIFO dari pesanan terverifikasi tertua.</p>
  <div id="orders"></div>
  <p class="msg" id="adminMsg" role="status"></p>
</section>
<section>
  <p class="kicker">Pengaturan demo</p>
  <h2>Angka demo yang bisa diubah.</h2>
  <p>Nilai voucher, hadiah gacha, minimum belanja, masa berlaku, dan jam operasional belum ada angka tuan. Nilai di sini demo terlabeli.</p>
  <div class="panel" id="settingsBox"></div>
  <div class="row"><button type="button" class="buy" id="saveSettings">Simpan pengaturan demo</button></div>
  <p class="msg" id="settingsMsg" role="status"></p>
  <div class="row"><button type="button" class="ghost" id="revokeSessions">Cabut semua sesi admin demo</button></div>
  <p class="small">Mengganti password admin demo otomatis menggugurkan sesi lama. Tombol ini untuk mencabut semua sesi sekarang juga. Sesi tidak menyimpan password.</p>
</section>
<section id="stagingBox">
  <p class="kicker">Staging demo</p>
  <h2>Reset dan jalan pintas waktu.</h2>
  <p>Khusus staging dan hanya sesudah login admin. Reset menghapus pesanan, bukti, voucher, klaim gacha, dan sesi demo, lalu menanam ulang katalog demo.</p>
  <div class="row">
    <button type="button" class="ghost" id="advanceBtn">Maju 31 menit demo</button>
    <button type="button" class="ghost" id="resetBtn">Reset data demo</button>
  </div>
  <p class="msg" id="stagingMsg" role="status"></p>
</section>
</div>
</div>
<script>
const $=id=>document.getElementById(id);
const money=n=>"Rp"+Number(n).toLocaleString("id-ID");
const esc=v=>String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const STATE_LABELS={awaiting_payment:"menunggu pembayaran",awaiting_verification:"menunggu verifikasi admin",proof_rejected:"bukti ditolak admin",verified_queued:"terverifikasi, antre kirim",delivered:"terkirim",expired:"kedaluwarsa",cancelled:"dibatalkan",refund_pending:"refund diajukan",refunded:"refund selesai"};
const stateLabel=st=>STATE_LABELS[st]||"status tidak dikenal";
const STAGING_ENABLED=${stagingEnabled ? "true" : "false"};
function csrfToken(){const m=document.cookie.match(/(?:^|; )tera_csrf=([^;]*)/)||document.cookie.match(/(?:^|; )tera_login_csrf=([^;]*)/);return m?decodeURIComponent(m[1]):""}
async function api(path,opts){
  opts=opts||{};
  if((opts.method||"GET")!=="GET"){opts.headers={...(opts.headers||{}),"x-csrf-token":csrfToken()}}
  const res=await fetch(path,opts);
  const data=await res.json().catch(()=>({}));
  if(!res.ok)throw new Error(data.message||"Ada yang gagal demo.");
  return data;
}
function msg(id,text,ok){const m=$(id);m.textContent=text;m.className="msg "+(ok?"ok":"err")}
async function refresh(){
  try{
    const data=await api("/api/admin/orders");
    $("loginBox").hidden=true;$("adminMain").hidden=false;$("logoutBtn").hidden=false;
    renderOrders(data.orders);renderSettings(data.settings);
  }catch(e){$("loginBox").hidden=false;$("adminMain").hidden=true;$("logoutBtn").hidden=true}
}
function renderOrders(orders){
  const box=$("orders");
  if(orders.length===0){box.innerHTML="<p>Belum ada pesanan demo.</p>";return}
  box.innerHTML=orders.map(o=>{
    const items=o.items.map(i=>esc(i.name)+" x"+Number(i.qty)).join(", ");
    const proof=o.proofPath?'<a href="'+esc(o.proofPath)+'" target="_blank" rel="noopener">Lihat bukti demo</a>'+(o.proofReviewed?" (sudah ditandai diperiksa)":" (belum ditandai diperiksa)"):"Belum ada bukti";
    const history=o.history.map(h=>stateLabel(h.to)).join(" lalu ");
    return "<div class='panel'><h3>"+esc(o.code)+" demo, "+esc(stateLabel(o.state))+"</h3>"
      +"<p>Username terkunci: <strong>"+esc(o.username)+"</strong><br>Item: "+items+"<br>Total nominal unik: <strong>"+money(o.total)+" demo</strong> (unik tambah "+money(o.uniqueNominal)+")<br>Voucher: "+esc(o.voucherCode||"tidak ada")+"<br>Bukti versi "+Number(o.proofVersion||0)+": "+proof+"</p>"
      +"<p class='small'>Riwayat status: "+esc(history)+"</p>"
      +(o.state==="awaiting_verification"?"<div class='check'>"
      +"<label><input type='checkbox' id='chk-nominal-"+esc(o.id)+"'> Nominal unik cocok demo</label>"
      +"<label><input type='checkbox' id='chk-transaksi-"+esc(o.id)+"'> Transaksi masuk asli cocok demo</label>"
      +"<label><input type='checkbox' id='chk-username-"+esc(o.id)+"'> Username cocok demo</label></div>":"")
      +"<div class='row'>"
      +(o.state==="awaiting_verification"?"<button type='button' class='buy' data-verify='"+esc(o.id)+"'>Tandai terverifikasi demo</button>":"")
      +(o.state==="verified_queued"?"<button type='button' class='buy' data-deliver='"+esc(o.id)+"'>Tandai terkirim demo</button>":"")
      +(["awaiting_payment","awaiting_verification","proof_rejected"].includes(o.state)?"<button type='button' class='ghost' data-cancel='"+esc(o.id)+"'>Batalkan demo</button>":"")
      +(o.state==="verified_queued"?"<button type='button' class='ghost' data-refund='"+esc(o.id)+"'>Ajukan refund demo</button>":"")
      +(o.state==="refund_pending"?"<button type='button' class='ghost' data-refunded='"+esc(o.id)+"'>Refund selesai demo</button>":"")
      +(o.state==="awaiting_verification"&&o.proofPath?"<button type='button' class='ghost' data-reviewed='"+esc(o.id)+"'>Tandai bukti diperiksa demo</button>":"")
      +(o.state==="awaiting_verification"&&o.proofPath?"<button type='button' class='ghost' data-reject='"+esc(o.id)+"'>Tolak bukti demo</button>":"")
      +(o.state==="refund_pending"?"<button type='button' class='ghost' data-refundcancel='"+esc(o.id)+"'>Batalkan refund demo</button>":"")
      +"</div>"

  }).join("");
  let acting=false;
  const act=async(path,body,btn)=>{
    if(acting)return;acting=true;
    const buttons=[...box.querySelectorAll("button")];buttons.forEach(b=>b.disabled=true);
    try{await api(path,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(body||{})});msg("adminMsg","Berhasil demo.",true);await refresh()}
    catch(e){msg("adminMsg",e.message,false);buttons.forEach(b=>b.disabled=false)}
    finally{acting=false}
  };
  box.querySelectorAll("[data-verify]").forEach(b=>b.addEventListener("click",()=>act("/api/admin/orders/"+b.dataset.verify+"/verify",{checklist:{
    nominalCocok:$("chk-nominal-"+b.dataset.verify).checked,
    transaksiMasuk:$("chk-transaksi-"+b.dataset.verify).checked,
    usernameCocok:$("chk-username-"+b.dataset.verify).checked}})));
  box.querySelectorAll("[data-deliver]").forEach(b=>b.addEventListener("click",()=>act("/api/admin/orders/"+b.dataset.deliver+"/deliver")));
  box.querySelectorAll("[data-cancel]").forEach(b=>b.addEventListener("click",()=>act("/api/admin/orders/"+b.dataset.cancel+"/cancel")));
  box.querySelectorAll("[data-refund]").forEach(b=>b.addEventListener("click",()=>act("/api/admin/orders/"+b.dataset.refund+"/refund")));
  box.querySelectorAll("[data-refunded]").forEach(b=>b.addEventListener("click",()=>act("/api/admin/orders/"+b.dataset.refunded+"/refunded")));
  box.querySelectorAll("[data-reviewed]").forEach(b=>b.addEventListener("click",()=>act("/api/admin/orders/"+b.dataset.reviewed+"/proof-reviewed")));
  box.querySelectorAll("[data-reject]").forEach(b=>b.addEventListener("click",()=>act("/api/admin/orders/"+b.dataset.reject+"/proof-reject")));
  box.querySelectorAll("[data-refundcancel]").forEach(b=>b.addEventListener("click",()=>act("/api/admin/orders/"+b.dataset.refundcancel+"/refund-cancel")));
}
function localDateTimeValue(ms){
  if(!ms)return "";
  const d=new Date(ms);const pad=n=>String(n).padStart(2,"0");
  return d.getFullYear()+"-"+pad(d.getMonth()+1)+"-"+pad(d.getDate())+"T"+pad(d.getHours())+":"+pad(d.getMinutes());
}
const SETTING_FIELDS=[
  ["voucherDemoAmount","Nilai voucher demo bawaan"],
  ["voucherMinSpend","Minimum belanja voucher demo"],
  ["gachaVoucherExpiryDays","Masa berlaku voucher gacha demo, hari"],
  ["sessionHours","Lama sesi admin demo, jam"]
];
function renderSettings(s){
  $("settingsBox").innerHTML=SETTING_FIELDS.map(([key,label])=>
    "<label for='set-"+key+"'>"+esc(label)+"</label><input type='number' id='set-"+key+"' value='"+esc(s[key])+"'>").join("")
    +"<label for='set-voucherDemoCode'>Kode voucher demo bawaan</label><input type='text' id='set-voucherDemoCode' value='"+esc(s.voucherDemoCode)+"'>"
    +"<label for='set-operatingHoursText'>Jam operasional demo</label><input type='text' id='set-operatingHoursText' value='"+esc(s.operatingHoursText)+"'>"
    +"<label for='set-tier-kecil'>Hadiah gacha tier kecil demo</label><input type='number' id='set-tier-kecil' value='"+esc(s.gachaTierAmounts.kecil)+"'>"
    +"<label for='set-tier-sedang'>Hadiah gacha tier sedang demo</label><input type='number' id='set-tier-sedang' value='"+esc(s.gachaTierAmounts.sedang)+"'>"
    +"<label for='set-tier-besar'>Hadiah gacha tier besar demo</label><input type='number' id='set-tier-besar' value='"+esc(s.gachaTierAmounts.besar)+"'>"
    +"<label for='set-flashSaleItemId'>Item flash sale demo, id item</label><input type='text' id='set-flashSaleItemId' value='"+esc(s.flashSaleItemId)+"'>"
    +"<label for='set-flashSalePrice'>Harga flash sale demo</label><input type='number' id='set-flashSalePrice' value='"+esc(s.flashSalePrice)+"'>"
    +"<label for='set-flashSaleStartsAt'>Flash sale demo mulai, waktu perangkat admin</label><input type='datetime-local' id='set-flashSaleStartsAt' value='"+esc(localDateTimeValue(s.flashSaleStartsAt))+"'>"
    +"<label for='set-flashSaleEndsAt'>Flash sale demo selesai, waktu perangkat admin</label><input type='datetime-local' id='set-flashSaleEndsAt' value='"+esc(localDateTimeValue(s.flashSaleEndsAt))+"'>"
    +"<p class='small'>Waktu flash sale demo dibaca dan ditampilkan dalam zona waktu perangkat admin ini, lalu disimpan server sebagai waktu mutlak. Cek zona waktu perangkat sebelum menyimpan.</p>"
    +"<label><input type='checkbox' id='set-flashSaleEnabled' "+(s.flashSaleEnabled?"checked":"")+"> Flash sale demo aktif</label>"
    +"<p class='small'>Mengganti kode mencabut kode demo lama, mengganti nilai atau minimum menyegarkan kode yang sama hanya bila belum pernah dipakai.</p>";
}
$("saveSettings").addEventListener("click",async()=>{
  const btn=$("saveSettings");if(btn.disabled)return;btn.disabled=true;
  const patch={operatingHoursText:$("set-operatingHoursText").value,voucherDemoCode:$("set-voucherDemoCode").value,gachaTierAmounts:{kecil:Number($("set-tier-kecil").value),sedang:Number($("set-tier-sedang").value),besar:Number($("set-tier-besar").value)},flashSaleEnabled:$("set-flashSaleEnabled").checked,flashSaleItemId:$("set-flashSaleItemId").value.trim(),flashSalePrice:Number($("set-flashSalePrice").value),flashSaleStartsAt:$("set-flashSaleStartsAt").value?new Date($("set-flashSaleStartsAt").value).getTime():0,flashSaleEndsAt:$("set-flashSaleEndsAt").value?new Date($("set-flashSaleEndsAt").value).getTime():0};
  SETTING_FIELDS.forEach(([key])=>{patch[key]=Number($("set-"+key).value)});
  try{await api("/api/admin/settings",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(patch)});msg("settingsMsg","Pengaturan demo tersimpan.",true)}
  catch(e){msg("settingsMsg",e.message,false)}finally{btn.disabled=false}
});
$("revokeSessions").addEventListener("click",async()=>{
  if(!confirm("Cabut semua sesi admin demo? Semua admin harus masuk lagi."))return;
  try{await api("/api/admin/sessions/revoke-all",{method:"POST"});msg("settingsMsg","Semua sesi admin demo dicabut, masuk lagi ya.",true);refresh()}
  catch(e){msg("settingsMsg",e.message,false)}
});
$("loginBtn").addEventListener("click",async()=>{
  const btn=$("loginBtn");if(btn.disabled)return;btn.disabled=true;
  try{await api("/api/admin/login",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({password:$("password").value})});msg("loginMsg","Masuk demo berhasil.",true);refresh()}
  catch(e){msg("loginMsg",e.message,false)}finally{btn.disabled=false}
});
$("logoutBtn").addEventListener("click",async()=>{
  await api("/api/admin/logout",{method:"POST"});refresh();
});
$("advanceBtn").addEventListener("click",async()=>{
  if(!confirm("Maju 31 menit staging demo? Pesanan pending bisa kedaluwarsa."))return;
  try{await api("/api/admin/staging/time",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({advanceMs:31*60*1000})});msg("stagingMsg","Waktu staging demo maju 31 menit.",true);refresh()}
  catch(e){msg("stagingMsg",e.message,false)}
});
$("resetBtn").addEventListener("click",async()=>{
  if(!confirm("Reset semua data staging demo? Pesanan, bukti, voucher, dan sesi demo terhapus."))return;
  try{await api("/api/admin/staging/reset",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({confirm:"reset-data-demo"})});msg("stagingMsg","Data demo direset. Sesi ikut putus, masuk lagi ya.",true);refresh()}
  catch(e){msg("stagingMsg",e.message,false)}
});
if(!STAGING_ENABLED)$("stagingBox").hidden=true;
refresh();
</script>
</body>
</html>`;
}
