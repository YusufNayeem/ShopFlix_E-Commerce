/* ShopFlix - JavaScript for the frontend features.
   Cart, wishlist and promo are kept in the browser (localStorage).
   Accounts, orders and contact messages are saved in MongoDB through the FastAPI backend. */

var FREE_OVER = 2000;   // free delivery above this amount
var DELIVERY = 100;     // delivery charge otherwise

/* ---------- small helpers ---------- */
function $(s){ return document.querySelector(s); }
function $all(s){ return document.querySelectorAll(s); }
function get(key, def){
    try { var v = JSON.parse(localStorage.getItem(key)); return v === null ? def : v; }
    catch(e){ return def; }
}
function save(key, val){ localStorage.setItem(key, JSON.stringify(val)); }
function money(n){ return n.toLocaleString('en-US') + '৳'; }
function findProduct(id){ return PRODUCTS.find(function(p){ return p.id == id; }); }
function isEmail(v){ return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v); }
function param(name){ return new URLSearchParams(location.search).get(name); }
function esc(t){
    return String(t === undefined || t === null ? '' : t).replace(/[&<>"']/g, function(c){
        return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
}

/* ---------- talking to the FastAPI backend ---------- */
// Works everywhere: local (uvicorn), Live Server / file, and online (same address as the website)
var API = (location.protocol === 'file:' || location.port === '5500')
    ? 'http://127.0.0.1:8000/api'
    : location.origin + '/api';

function errText(data){
    var d = data && data.detail;
    if (typeof d === 'string') return d;
    if (Array.isArray(d) && d.length) return String(d[0].msg).replace(/^Value error, /, '');
    return 'Something went wrong. Please try again.';
}
function api(path, method, body){
    var headers = { 'Content-Type': 'application/json' };
    var token = get('sf_token', null);
    if (token) headers['Authorization'] = 'Bearer ' + token;
    return fetch(API + path, { method: method || 'GET', headers: headers, body: body ? JSON.stringify(body) : undefined })
        .then(function(res){
            return res.json().catch(function(){ return {}; }).then(function(data){
                if (!res.ok) { var e = new Error(errText(data)); e.status = res.status; throw e; }
                return data;
            });
        });
}
function fail(e){
    toast(e.status ? e.message : 'Cannot reach the server. Is the backend running?', 'error');
}
function clearSession(){ localStorage.removeItem('sf_user'); localStorage.removeItem('sf_token'); }

function toast(msg, type){
    var t = document.createElement('div');
    t.className = 'toast ' + (type || 'ok');
    t.innerHTML = '<i class="ri-' + (type === 'error' ? 'error-warning' : 'checkbox-circle') + '-fill"></i> ' + msg;
    document.body.appendChild(t);
    setTimeout(function(){ t.classList.add('show'); }, 20);
    setTimeout(function(){ t.classList.remove('show'); setTimeout(function(){ t.remove(); }, 400); }, 2800);
}

/* ---------- cart ---------- */
function getCart(){ return get('sf_cart', []).filter(function(i){ return findProduct(i.id); }); }
function addToCart(id, qty, size){
    var cart = getCart();
    var found = cart.find(function(i){ return i.id == id && i.size == size; });
    if (found) { found.qty += qty; } else { cart.push({ id: Number(id), qty: qty, size: size || '' }); }
    save('sf_cart', cart);
    updateBadges();
}
function totals(){
    var sub = 0;
    getCart().forEach(function(i){ sub += findProduct(i.id).price * i.qty; });
    var promo = get('sf_promo', '');
    var disc = promo === 'SHOP10' ? Math.round(sub * 0.1) : 0;
    var ship = (sub === 0 || sub >= FREE_OVER || promo === 'FREESHIP') ? 0 : DELIVERY;
    return { sub: sub, disc: disc, ship: ship, total: sub - disc + ship };
}

/* ---------- wishlist ---------- */
function getWish(){ return get('sf_wish', []); }
function toggleWish(id){
    var w = getWish();
    var idx = w.indexOf(Number(id));
    if (idx > -1) { w.splice(idx, 1); toast('Removed from wishlist'); }
    else { w.push(Number(id)); toast('Added to wishlist'); }
    save('sf_wish', w);
    updateBadges();
}

/* ---------- badges, hearts, login state ---------- */
function updateBadges(){
    var c = getCart().reduce(function(s, i){ return s + i.qty; }, 0);
    var w = getWish().length;
    $all('[data-cartcount]').forEach(function(e){ e.textContent = c; e.classList.toggle('zero', c === 0); });
    $all('[data-wishcount]').forEach(function(e){ e.textContent = w; e.classList.toggle('zero', w === 0); });
    var wish = getWish();
    $all('[data-wish]').forEach(function(b){
        var on = wish.indexOf(Number(b.dataset.wish)) > -1;
        b.classList.toggle('active', on);
        var ic = b.querySelector('i');
        if (ic) ic.className = on ? 'ri-heart-fill' : 'ri-heart-line';
    });
}
function authUI(){
    var u = get('sf_user', null);
    $all('[data-guest]').forEach(function(e){ e.style.display = u ? 'none' : ''; });
    $all('[data-user]').forEach(function(e){ e.style.display = u ? '' : 'none'; });
    $all('[data-username]').forEach(function(e){ if (u) e.textContent = u.name.split(' ')[0]; });
    // sellers and admins ("staff") do not shop: hide the customer menu, icons, search and Orders link
    var staff = !!u && (u.role === 'seller' || u.role === 'admin');
    $all('.navdiv ul > li').forEach(function(li){
        if (li.hasAttribute('data-user') || li.hasAttribute('data-guest')) return;
        li.style.display = staff ? 'none' : '';
    });
    $all('.orderlink:not(.dashlink)').forEach(function(e){ e.style.display = staff ? 'none' : ''; });
    $all('.navdiv .search').forEach(function(e){ e.style.display = staff ? 'none' : ''; });
    $all('footer .col2, footer .col3').forEach(function(e){ e.style.display = staff ? 'none' : ''; });
    $all('.navdiv .logo').forEach(function(a){ a.href = staff ? homeFor(u) : 'homepage.html'; });
    // sellers and admins get a Dashboard link in the menu
    $all('.dashlink').forEach(function(e){ e.remove(); });
    if (staff) {
        $all('[data-user]').forEach(function(li){
            var a = document.createElement('a');
            a.className = 'orderlink dashlink';
            a.href = u.role === 'admin' ? 'admin.html' : 'seller.html';
            a.textContent = 'Dashboard';
            li.insertBefore(a, li.querySelector('.orderlink'));
        });
    }
}
function homeFor(user){
    return user.role === 'admin' ? 'admin.html' : user.role === 'seller' ? 'seller.html' : 'homepage.html';
}

/* ---------- form helpers ---------- */
function setErr(input, msg){
    var f = input.closest('.field');
    f.classList.add('bad');
    f.querySelector('.err').textContent = msg;
    return false;
}
function need(form, name, msg){
    var i = form.elements[name];
    if (!i.value.trim()) return setErr(i, msg || 'This field is required');
    return true;
}
function needEmail(form, name){
    var i = form.elements[name];
    if (!i.value.trim()) return setErr(i, 'E-mail is required');
    if (!isEmail(i.value.trim())) return setErr(i, 'Please enter a valid e-mail');
    return true;
}

/* ---------- form submit handlers ---------- */
var handlers = {
    login: function(f){
        var ok = needEmail(f, 'email');
        ok = need(f, 'password', 'Password is required') && ok;
        if (!ok) return;
        api('/auth/login', 'POST', { email: f.elements.email.value.trim(), password: f.elements.password.value })
            .then(function(r){
                save('sf_token', r.token);
                save('sf_user', r.user);
                toast('Welcome back, ' + r.user.name + '!');
                setTimeout(function(){ location.href = param('next') || homeFor(r.user); }, 900);
            })
            .catch(function(e){ if (e.status === 401) setErr(f.elements.password, e.message); else fail(e); });
    },
    signup: function(f){
        var ok = need(f, 'name', 'Please enter your name');
        ok = needEmail(f, 'email') && ok;
        var pw = f.elements.password.value;
        if (pw.length < 6) ok = setErr(f.elements.password, 'Password must be at least 6 characters') && ok;
        if (f.elements.confirm.value !== pw || !f.elements.confirm.value) ok = setErr(f.elements.confirm, 'Passwords do not match') && ok;
        if (!ok) return;
        api('/auth/signup', 'POST', { name: f.elements.name.value.trim(), email: f.elements.email.value.trim(), password: pw, role: f.elements.role.value })
            .then(function(r){
                save('sf_token', r.token);
                save('sf_user', r.user);
                toast('Account created! Welcome, ' + r.user.name);
                setTimeout(function(){ location.href = homeFor(r.user); }, 900);
            })
            .catch(function(e){ if (e.status === 409) setErr(f.elements.email, e.message); else fail(e); });
    },
    contact: function(f){
        var ok = need(f, 'name');
        ok = needEmail(f, 'email') && ok;
        ok = need(f, 'subject') && ok;
        if (f.elements.message.value.trim().length < 10) ok = setErr(f.elements.message, 'Message must be at least 10 characters') && ok;
        if (!ok) return;
        api('/contact', 'POST', {
            name: f.elements.name.value.trim(), email: f.elements.email.value.trim(),
            subject: f.elements.subject.value.trim(), message: f.elements.message.value.trim()
        }).then(function(){
            f.reset();
            $('#formok').style.display = 'block';
            toast('Message sent successfully!');
        }).catch(fail);
    },
    review: function(f){
        var ok = need(f, 'name');
        if (f.elements.comment.value.trim().length < 5) ok = setErr(f.elements.comment, 'Please write a few words') && ok;
        if (!ok) return;
        var n = f.elements.name.value.trim(), r = Number(f.elements.rating.value);
        var d = document.createElement('div');
        d.className = 'rev';
        d.innerHTML = '<div class="avatar">' + n[0].toUpperCase() + '</div><div><h4></h4><div class="star">' + '★'.repeat(r) + '</div><p></p></div>';
        d.querySelector('h4').textContent = n;
        d.querySelector('p').textContent = f.elements.comment.value.trim();
        $('#revlist').prepend(d);
        $('#revcount').textContent = $all('#revlist .rev').length;
        f.reset();
        toast('Thanks for your review!');
    },
    comment: function(f){
        var ok = need(f, 'name');
        if (f.elements.comment.value.trim().length < 3) ok = setErr(f.elements.comment, 'Please write a comment') && ok;
        if (!ok) return;
        var n = f.elements.name.value.trim();
        var d = document.createElement('div');
        d.className = 'rev';
        d.innerHTML = '<div class="avatar">' + n[0].toUpperCase() + '</div><div><h4></h4><p></p></div>';
        d.querySelector('h4').textContent = n;
        d.querySelector('p').textContent = f.elements.comment.value.trim();
        $('#commentlist').appendChild(d);
        $('#ccount').textContent = $all('#commentlist .rev').length;
        f.reset();
        toast('Comment posted!');
    },
    checkout: function(f){
        var ok = need(f, 'name');
        var ph = f.elements.phone.value.trim();
        if (!ph) ok = setErr(f.elements.phone, 'Phone number is required') && ok;
        else if (!/^(\+?88)?01[3-9]\d{8}$/.test(ph)) ok = setErr(f.elements.phone, 'Enter a valid Bangladeshi number') && ok;
        ok = needEmail(f, 'email') && ok;
        ok = need(f, 'address', 'Please enter your address') && ok;
        ok = need(f, 'city', 'Please select your city') && ok;
        var pay = f.elements.pay.value;
        if (pay !== 'Cash on Delivery') {
            var digits = f.elements.payno.value.replace(/\D/g, '');
            var need2 = pay === 'Card' ? 16 : 11;
            if (digits.length !== need2) ok = setErr(f.elements.payno, 'Enter a valid ' + (pay === 'Card' ? '16 digit card' : pay) + ' number') && ok;
        }
        if (!ok) return;
        var btn = f.querySelector('button[type="submit"]');
        btn.disabled = true;
        // we send ONLY ids and quantities - the server finds the prices itself.
        // The card / bKash number is checked here but never sent or stored.
        api('/orders', 'POST', {
            name: f.elements.name.value.trim(), phone: ph, email: f.elements.email.value.trim(),
            address: f.elements.address.value.trim(), city: f.elements.city.value,
            payment_method: pay, promo: get('sf_promo', ''),
            items: getCart().map(function(i){ return { product_id: i.id, qty: i.qty, size: i.size || '' }; })
        }).then(function(order){
            save('sf_cart', []);
            save('sf_promo', '');
            location.href = 'success.html?o=' + order.order_no;
        }).catch(function(e){
            btn.disabled = false;
            if (e.status === 401) { clearSession(); location.href = 'login.html?next=checkout.html'; return; }
            fail(e);
        });
    }
};

/* ---------- catalog: products come from the database ---------- */
var STARS = '<i class="ri-star-fill"></i><i class="ri-star-fill"></i><i class="ri-star-fill"></i><i class="ri-star-fill"></i><i class="ri-star-fill"></i>';
var SIZES = { shoes: ['38', '39', '40', '41', '42', '43', '44'], clothing: ['S', 'M', 'L', 'XL', 'XXL'] };

function applyCatalog(list){
    PRODUCTS.length = 0;
    list.forEach(function(p){ PRODUCTS.push(p); });
}
function cacheProduct(p){
    // remember one product (used by the product page) so the cart can find it later
    var list = get('sf_catalog', []).filter(function(x){ return x.id !== p.id; });
    list.push(p);
    save('sf_catalog', list);
    if (!findProduct(p.id)) PRODUCTS.push(p);
}
function productCard(p){
    var soldOut = p.stock !== undefined && p.stock <= 0;
    var badge = soldOut ? 'Sold out' : (p.badge || '');
    var go = "document.location='product.html?id=" + p.id + "'";
    return '<div class="product" data-id="' + p.id + '" data-name="' + esc(p.name.toLowerCase()) + '" data-cat="' + esc(p.cat) + '" data-price="' + p.price + '">' +
        (badge ? '<span class="badge">' + esc(badge) + '</span>' : '') +
        '<button class="wishbtn" data-wish="' + p.id + '" title="Add to wishlist"><i class="ri-heart-line"></i></button>' +
        '<div class="pimg" onclick="' + go + '"><img src="' + esc(p.img) + '" alt="' + esc(p.name) + '"></div>' +
        '<div class="star">' + STARS + '</div>' +
        '<h5>' + esc(p.name) + '</h5>' +
        '<h4>' + money(p.price) + (p.old ? ' <del>' + money(p.old) + '</del>' : '') + '</h4>' +
        '<button class="buy1" onclick="' + go + '">Buy Now</button></div>';
}
function rebuildShopGrid(){
    var g = $('#shopgrid');
    if (g) g.innerHTML = PRODUCTS.map(productCard).join('');
}
function loadCatalog(){
    api('/products').then(function(list){
        save('sf_catalog', list);
        applyCatalog(list);
        // redraw everything that shows product data
        if ($('#shopgrid')) { rebuildShopGrid(); initShop(); }
        renderCart(); renderWish(); drawCheckoutSummary(); updateBadges();
    }).catch(function(){ /* backend offline: keep using the saved / built-in products */ });
}

/* ---------- page: product.html (one page for ALL products) ---------- */
function productHTML(p){
    var stock = p.stock === undefined ? 99 : p.stock;
    var sizes = SIZES[p.cat];
    var stockText = stock <= 0 ? 'Out of stock' : (stock <= 5 ? 'Only ' + stock + ' left' : 'In stock');
    var desc = p.desc || 'Carefully checked before it leaves our store, with fast delivery and a 7-day easy return policy.';
    var sizeBox = sizes ? '<select id="size" data-need="1"><option value="">Select Size</option>' +
        sizes.map(function(z){ return '<option>' + z + '</option>'; }).join('') + '</select>' : '';
    return '<section class="detail" data-id="' + p.id + '" data-stock="' + stock + '"' + (stock <= 0 ? ' data-out="1"' : '') + '>' +
        '<div class="dimg"><img src="' + esc(p.img) + '" alt="' + esc(p.name) + '"></div>' +
        '<div class="dinfo"><p class="dcat">' + esc(CATNAMES[p.cat] || p.cat) + '</p><h1>' + esc(p.name) + '</h1>' +
        '<div class="star">★★★★★ <span>(3 reviews)</span></div>' +
        '<h2>' + money(p.price) + (p.old ? ' <del>' + money(p.old) + '</del>' : '') + '</h2>' +
        '<p class="stock' + (stock <= 0 ? ' out' : '') + '"><i class="ri-' + (stock <= 0 ? 'close-circle' : 'checkbox-circle') + '-fill"></i> ' + stockText + '</p>' +
        '<p class="ddesc">' + esc(desc) + '</p>' + sizeBox +
        '<div class="qty"><button id="qminus">-</button><span id="qval">1</span><button id="qplus">+</button></div>' +
        '<div class="dbtn"><button class="cartbtn" id="addcart"><i class="ri-shopping-bag-line"></i> Add to Cart</button>' +
        '<button class="buybtn" id="buynow">Buy Now</button>' +
        '<button class="heart" data-wish="' + p.id + '" title="Add to wishlist"><i class="ri-heart-line"></i></button></div>' +
        '<ul class="dlist"><li><i class="ri-truck-line"></i> Free delivery over 2,000৳</li><li><i class="ri-arrow-go-back-line"></i> 7 days easy return</li><li><i class="ri-shield-check-line"></i> 100% original product</li></ul>' +
        '</div></section>' +
        '<section class="tabsec"><div class="tabbar"><button class="on" data-tab="t1">Description</button><button data-tab="t2">Details</button><button data-tab="t3">Reviews (<span id="revcount">3</span>)</button></div>' +
        '<div class="tabpane on" id="t1"><p>' + esc(desc) + '</p></div>' +
        '<div class="tabpane" id="t2"><ul class="dl2"><li><span>Category</span><span>' + esc(CATNAMES[p.cat] || p.cat) + '</span></li><li><span>Product ID</span><span>SF-' + (1000 + p.id) + '</span></li>' +
        (p.seller_name ? '<li><span>Sold by</span><span>' + esc(p.seller_name) + '</span></li>' : '') +
        '<li><span>Delivery</span><span>2-3 working days</span></li><li><span>Return</span><span>7 days</span></li></ul></div>' +
        '<div class="tabpane" id="t3"><div id="revlist">' +
        '<div class="rev"><div class="avatar">R</div><div><h4>Rafi</h4><div class="star">★★★★★</div><p>Excellent quality, exactly as shown in the pictures. Delivery was quick too.</p></div></div>' +
        '<div class="rev"><div class="avatar">N</div><div><h4>Nusrat</h4><div class="star">★★★★★</div><p>Very happy with this purchase. Worth every taka.</p></div></div>' +
        '<div class="rev"><div class="avatar">T</div><div><h4>Tanvir</h4><div class="star">★★★★★</div><p>Good product and nice packaging. Will buy again.</p></div></div></div>' +
        '<form data-form="review" class="revform" novalidate><h3>Write a review</h3>' +
        '<div class="field"><input name="name" type="text" placeholder="Your name"><small class="err"></small></div>' +
        '<div class="field"><select name="rating"><option value="5">5 stars</option><option value="4">4 stars</option><option value="3">3 stars</option><option value="2">2 stars</option><option value="1">1 star</option></select></div>' +
        '<div class="field"><textarea name="comment" placeholder="Share your experience..."></textarea><small class="err"></small></div>' +
        '<button type="submit">Submit Review</button></form></div></section>';
}
function initProductPage(){
    var root = $('#productroot');
    if (!root) return;
    var id = Number(param('id'));
    function show(p){
        cacheProduct(p);
        document.title = p.name + ' - ShopFlix';
        $('#phtitle').textContent = p.name;
        $('#phcat').textContent = CATNAMES[p.cat] || p.cat;
        root.innerHTML = productHTML(p);
        var related = PRODUCTS.filter(function(x){ return x.cat === p.cat && x.id !== p.id; });
        if (related.length < 4) related = related.concat(PRODUCTS.filter(function(x){ return x.cat !== p.cat; }));
        $('#relatedgrid').innerHTML = related.slice(0, 4).map(productCard).join('');
        initDetail();
        updateBadges();
    }
    function notFound(){
        root.innerHTML = '<div class="empty"><i class="ri-error-warning-line"></i><h3>Product not found</h3><p>This product may have been removed</p><button onclick="document.location=\'shop.html\'">Back to Shop</button></div>';
    }
    api('/products/' + id).then(show).catch(function(e){
        var local = findProduct(id);
        if (local && !e.status) show(local);    // server offline: use the saved copy
        else notFound();
    });
}

/* ---------- page: shop (search, filter, sort) ---------- */
function initShop(){
    var grid = $('#shopgrid');
    if (!grid) return;
    var cards = [].slice.call(grid.children);
    cards.forEach(function(c, i){ c.dataset.idx = i; });
    var cat = 'all', q = param('q') || '', sort = 'default';
    var hash = location.hash.replace('#', '');
    if (CATNAMES[hash]) cat = hash;
    $('#shopsearch').value = q;

    function apply(){
        var shown = 0;
        cards.forEach(function(c){
            var ok = (cat === 'all' || c.dataset.cat === cat) && c.dataset.name.indexOf(q.toLowerCase().trim()) > -1;
            c.style.display = ok ? '' : 'none';
            if (ok) shown++;
        });
        var sorted = cards.slice().sort(function(a, b){
            if (sort === 'low') return a.dataset.price - b.dataset.price;
            if (sort === 'high') return b.dataset.price - a.dataset.price;
            if (sort === 'az') return a.dataset.name.localeCompare(b.dataset.name);
            return a.dataset.idx - b.dataset.idx;
        });
        sorted.forEach(function(c){ grid.appendChild(c); });
        $all('.cats button').forEach(function(b){ b.classList.toggle('on', b.dataset.cat === cat); });
        $('#rescount').textContent = 'Showing ' + shown + ' product' + (shown === 1 ? '' : 's') + (q ? ' for "' + q + '"' : '');
        $('#noresult').style.display = shown ? 'none' : 'block';
    }
    $all('.cats button').forEach(function(b){ b.onclick = function(){ cat = b.dataset.cat; apply(); }; });
    $('#shopsearch').oninput = function(){ q = this.value; apply(); };
    $('#shopsort').onchange = function(){ sort = this.value; apply(); };
    apply();
}

/* ---------- page: product details ---------- */
function initDetail(){
    var d = $('.detail');
    if (!d) return;
    var id = d.dataset.id, qty = 1;
    var max = Math.min(10, Number(d.dataset.stock) || 10);   // never more than 10, never more than in stock
    $('#qplus').onclick = function(){ if (qty < max) qty++; $('#qval').textContent = qty; };
    $('#qminus').onclick = function(){ if (qty > 1) qty--; $('#qval').textContent = qty; };
    function add(){
        if (d.dataset.out) { toast('Sorry, this product is out of stock', 'error'); return false; }
        var sel = $('#size'), size = '';
        if (sel) {
            if (!sel.value) { sel.classList.add('bad'); toast('Please select a size first', 'error'); return false; }
            sel.classList.remove('bad');
            size = sel.value;
        }
        addToCart(id, qty, size);
        return true;
    }
    $('#addcart').onclick = function(){ if (add()) toast('Added to cart!'); };
    $('#buynow').onclick = function(){ if (add()) location.href = 'checkout.html'; };
    $all('.tabbar button').forEach(function(b){
        b.onclick = function(){
            $all('.tabbar button').forEach(function(x){ x.classList.remove('on'); });
            $all('.tabpane').forEach(function(x){ x.classList.remove('on'); });
            b.classList.add('on');
            $('#' + b.dataset.tab).classList.add('on');
        };
    });
}

/* ---------- page: cart ---------- */
function renderCart(){
    var box = $('#cartitems');
    if (!box) return;
    var cart = getCart(), t = totals();
    $('#carttitle').textContent = 'Shopping Bag (' + cart.reduce(function(s, i){ return s + i.qty; }, 0) + ' items)';
    if (!cart.length) {
        box.innerHTML = '<div class="empty"><i class="ri-shopping-bag-line"></i><h3>Your cart is empty</h3><p>Looks like you have not added anything yet</p></div>';
        $('#shipbar').style.display = 'none';
    } else {
        box.innerHTML = cart.map(function(i, n){
            var p = findProduct(i.id);
            return '<div class="citem"><img src="' + esc(p.img) + '" alt="">' +
                '<div class="cname"><h4>' + esc(p.name) + '</h4><p>' + CATNAMES[p.cat] + (i.size ? ' | Size: ' + i.size : '') + '</p></div>' +
                '<div class="qty"><button data-act="minus" data-i="' + n + '">-</button><span>' + i.qty + '</span><button data-act="plus" data-i="' + n + '">+</button></div>' +
                '<h4 class="cprice">' + money(p.price * i.qty) + '</h4>' +
                '<i class="ri-delete-bin-line" data-del="' + n + '"></i></div>';
        }).join('');
        var bar = $('#shipbar');
        bar.style.display = 'block';
        bar.textContent = t.sub >= FREE_OVER ? 'Great! You get free delivery on this order.' : 'Add ' + money(FREE_OVER - t.sub) + ' more to get free delivery.';
    }
    $('#sSub').textContent = money(t.sub);
    $('#sShip').textContent = t.ship ? money(t.ship) : 'Free';
    $('#sDisc').textContent = '- ' + money(t.disc);
    $('#sTotal').textContent = money(t.total);
    updateBadges();
}
function initCart(){
    if (!$('#cartitems')) return;
    renderCart();
    $('#cartitems').onclick = function(e){
        var cart = getCart(), el = e.target;
        if (el.dataset.act) {
            var i = Number(el.dataset.i);
            if (el.dataset.act === 'plus' && cart[i].qty < 10) cart[i].qty++;
            if (el.dataset.act === 'minus' && cart[i].qty > 1) cart[i].qty--;
        }
        if (el.dataset.del !== undefined) { cart.splice(Number(el.dataset.del), 1); toast('Item removed'); }
        save('sf_cart', cart);
        renderCart();
    };
    $('#applypromo').onclick = function(){
        var code = $('#promo').value.trim().toUpperCase(), m = $('#promomsg');
        if (code === 'SHOP10' || code === 'FREESHIP') {
            save('sf_promo', code);
            m.textContent = code === 'SHOP10' ? '10% discount applied!' : 'Free delivery applied!';
            m.className = 'okmsg';
        } else {
            save('sf_promo', '');
            m.textContent = 'Invalid promo code';
            m.className = 'badmsg';
        }
        renderCart();
    };
    $('#checkoutbtn').onclick = function(){
        if (!getCart().length) return toast('Your cart is empty', 'error');
        location.href = 'checkout.html';
    };
}

/* ---------- page: checkout ---------- */
function drawCheckoutSummary(){
    if (!$('#colist')) return;
    $('#colist').innerHTML = getCart().map(function(i){
        var p = findProduct(i.id);
        return '<p><span>' + esc(p.name) + ' x ' + i.qty + (i.size ? ' (' + i.size + ')' : '') + '</span><span>' + money(p.price * i.qty) + '</span></p>';
    }).join('');
    var t = totals();
    $('#cSub').textContent = money(t.sub);
    $('#cShip').textContent = t.ship ? money(t.ship) : 'Free';
    $('#cDisc').textContent = '- ' + money(t.disc);
    $('#cTotal').textContent = money(t.total);
}
function initCheckout(){
    var f = $('#checkoutform');
    if (!f) return;
    if (!getCart().length) { location.href = 'cart.html'; return; }
    if (!get('sf_token', null)) { location.href = 'login.html?next=checkout.html'; return; }
    var u = get('sf_user', null);
    if (u) { f.elements.name.value = u.name; f.elements.email.value = u.email; }
    drawCheckoutSummary();
    $all('.pay input').forEach(function(r){
        r.onchange = function(){
            $all('.pay').forEach(function(l){ l.classList.remove('on'); });
            r.parentNode.classList.add('on');
            var extra = $('#payextra');
            extra.style.display = r.value === 'Cash on Delivery' ? 'none' : 'block';
            f.elements.payno.placeholder = r.value === 'Card' ? 'Card number (16 digits)' : r.value + ' number';
        };
    });
}

/* ---------- page: wishlist ---------- */
function renderWish(){
    var g = $('#wishgrid');
    if (!g) return;
    var list = getWish().map(findProduct).filter(Boolean);
    g.innerHTML = list.map(function(p){
        return '<div class="product" data-id="' + p.id + '">' +
            (p.badge ? '<span class="badge">' + esc(p.badge) + '</span>' : '') +
            '<button class="wishbtn" data-wish="' + p.id + '"><i class="ri-heart-line"></i></button>' +
            '<div class="pimg" onclick="document.location=\'product.html?id=' + p.id + '\'"><img src="' + esc(p.img) + '" alt=""></div>' +
            '<h5>' + esc(p.name) + '</h5><h4>' + money(p.price) + '</h4>' +
            '<button class="buy1" onclick="document.location=\'product.html?id=' + p.id + '\'">View Product</button></div>';
    }).join('');
    $('#wishempty').style.display = list.length ? 'none' : 'block';
    $('#wishsub').textContent = list.length + ' saved item' + (list.length === 1 ? '' : 's');
    updateBadges();
}

/* ---------- page: orders & success ---------- */
function initOrders(){
    var box = $('#orderlist');
    if (!box) return;
    if (!get('sf_token', null)) { location.href = 'login.html?next=orders.html'; return; }
    function draw(orders){
        $('#orderempty').style.display = orders.length ? 'none' : 'block';
        box.innerHTML = orders.map(function(o){
            var items = o.items.map(function(i){
                return '<div class="oitem"><img src="' + esc(i.img) + '" alt=""><span>' + esc(i.name) + ' x ' + i.qty + '</span></div>';
            }).join('');
            return '<div class="ocard"><div class="otop"><div><h3>Order #' + esc(o.order_no) + '</h3><p>' + esc(o.date) + ' | ' + esc(o.payment_method) + '</p></div>' +
                '<span class="status ' + o.status.toLowerCase() + '">' + o.status + '</span></div>' + items +
                '<div class="obot"><p>Deliver to: ' + esc(o.address) + '</p><h4>Total: ' + money(o.total) + '</h4>' +
                (o.status === 'Processing' ? '<button data-cancel="' + esc(o.order_no) + '">Cancel Order</button>' : '') + '</div></div>';
        }).join('');
    }
    function load(){
        api('/orders').then(draw).catch(function(e){
            if (e.status === 401) { clearSession(); location.href = 'login.html?next=orders.html'; return; }
            fail(e);
        });
    }
    box.onclick = function(e){
        if (e.target.dataset.cancel === undefined) return;
        api('/orders/' + e.target.dataset.cancel + '/cancel', 'PATCH')
            .then(function(){ toast('Order cancelled'); load(); })
            .catch(fail);
    };
    load();
}

/* ---------- start everything ---------- */
document.addEventListener('DOMContentLoaded', function(){
    // sellers and admins may only use their dashboard (and login/signup pages)
    var me = get('sf_user', null);
    if (me && (me.role === 'seller' || me.role === 'admin')) {
        var page = location.pathname.split('/').pop() || 'homepage.html';
        if (['seller.html', 'admin.html', 'login.html', 'signup.html'].indexOf(page) === -1) {
            location.replace(homeFor(me));
            return;
        }
    }
    var cached = get('sf_catalog', null);
    if (cached && cached.length) { applyCatalog(cached); rebuildShopGrid(); }
    updateBadges();
    authUI();

    // mobile menu
    var mb = $('.menubtn');
    if (mb) mb.onclick = function(){ $('.navdiv ul').classList.toggle('open'); };

    // navbar search -> shop page
    var s = $('.search');
    if (s) s.onkeydown = function(e){ if (e.key === 'Enter' && s.value.trim()) location.href = 'shop.html?q=' + encodeURIComponent(s.value.trim()); };

    // back to top button
    var up = document.createElement('button');
    up.className = 'totop';
    up.innerHTML = '<i class="ri-arrow-up-line"></i>';
    up.onclick = function(){ window.scrollTo({ top: 0, behavior: 'smooth' }); };
    document.body.appendChild(up);
    window.addEventListener('scroll', function(){ up.classList.toggle('show', window.scrollY > 400); });

    // newsletter
    var nb = $('.newsbox button');
    if (nb) nb.onclick = function(){
        var i = $('.newsbox input');
        if (!isEmail(i.value.trim())) return toast('Please enter a valid e-mail', 'error');
        toast('Thanks for subscribing!');
        i.value = '';
    };
    // footer contact box
    var fb = $('.col3 button');
    if (fb) fb.onclick = function(){
        var inp = $all('.col3 input');
        if (!isEmail(inp[0].value.trim())) return toast('Please enter a valid e-mail', 'error');
        if (!inp[1].value.trim()) return toast('Please write your query', 'error');
        toast('Your query has been sent!');
        inp[0].value = ''; inp[1].value = '';
    };

    initShop(); initDetail(); initCart(); initCheckout(); renderWish(); initOrders(); initProductPage();
    loadCatalog();
    var no = $('#orderno');
    if (no && param('o')) no.textContent = '#' + param('o');
});

/* ---------- global clicks ---------- */
document.addEventListener('click', function(e){
    var el = e.target.closest('[data-wish]');
    if (el) { toggleWish(el.dataset.wish); renderWish(); return; }
    if (e.target.closest('[data-logout]')) { clearSession(); toast('Logged out'); authUI(); return; }
    var eye = e.target.closest('.eye');
    if (eye) {
        var inp = eye.parentNode.querySelector('input');
        inp.type = inp.type === 'password' ? 'text' : 'password';
        eye.className = inp.type === 'password' ? 'ri-eye-line eye' : 'ri-eye-off-line eye';
        return;
    }
    if (e.target.closest('[data-forgot]')) {
        e.preventDefault();
        var m = $('input[name="email"]');
        if (m && isEmail(m.value.trim())) toast('Password reset link sent to your e-mail');
        else toast('Enter your e-mail first', 'error');
        return;
    }
    if (e.target.closest('[data-copy]')) { if (navigator.clipboard) navigator.clipboard.writeText(location.href); toast('Link copied!'); }
});
document.addEventListener('submit', function(e){
    var f = e.target, type = f.dataset.form;
    if (!type) return;
    e.preventDefault();
    f.querySelectorAll('.field').forEach(function(x){ x.classList.remove('bad'); });
    handlers[type](f);
});