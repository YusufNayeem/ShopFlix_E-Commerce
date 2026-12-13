/* dash.js - logic for the Seller Center (seller.html) and the Admin Panel (admin.html).
   It uses helpers from script.js (api, toast, esc, money ...), so script.js is loaded first.
   The server checks the role on EVERY request; the checks here only decide what to show. */

(function(){
var PAGE = document.body.dataset.dash;      // 'seller' or 'admin'
if (!PAGE) return;
var ME = null;

/* ---------- small helpers ---------- */
function table(head, rows){
    if (!rows.length) return '<p class="dempty">Nothing here yet.</p>';
    return '<table><thead><tr>' + head.map(function(h){ return '<th>' + h + '</th>'; }).join('') + '</tr></thead><tbody>' +
        rows.map(function(r){ return '<tr>' + r.map(function(c){ return '<td>' + c + '</td>'; }).join('') + '</tr>'; }).join('') +
        '</tbody></table>';
}
function statCard(icon, color, label, value){
    return '<div class="scard"><div class="ic ' + color + '"><i class="' + icon + '"></i></div><div><h3>' + value + '</h3><p>' + label + '</p></div></div>';
}
function itemsHtml(items){
    return items.map(function(i){
        return '<div>' + esc(i.name) + ' × ' + i.qty + (i.size ? ' <small>(size ' + esc(i.size) + ')</small>' : '') + '</div>';
    }).join('');
}
function badge(status){ return '<span class="status ' + esc(status.toLowerCase()) + '">' + esc(status) + '</span>'; }
function toLogin(){ location.href = 'login.html?next=' + PAGE + '.html'; }
function contains(text, q){ return String(text).toLowerCase().indexOf(q.toLowerCase()) !== -1; }

/* ---------- sales chart (last 7 days) ---------- */
var MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
function parseDate(txt){            // "10 Dec 2026" -> Date
    var p = txt.split(' ');
    return new Date(Number(p[2]), MONTHS.indexOf(p[1]), Number(p[0]));
}
function dayKey(d){ return d.getFullYear() + '-' + d.getMonth() + '-' + d.getDate(); }
function shortMoney(n){ return n >= 1000 ? (n / 1000).toFixed(n >= 10000 ? 0 : 1) + 'k' : String(n); }
function chart(orders, valueOf){
    var days = [], i;
    for (i = 6; i >= 0; i--) {
        var d = new Date();
        d.setHours(0, 0, 0, 0);
        d.setDate(d.getDate() - i);
        days.push(d);
    }
    var sums = {};
    orders.forEach(function(o){
        if (o.status === 'Cancelled') return;
        var k = dayKey(parseDate(o.date));
        sums[k] = (sums[k] || 0) + valueOf(o);
    });
    var vals = days.map(function(d){ return sums[dayKey(d)] || 0; });
    var max = Math.max.apply(null, vals.concat([1]));
    return '<div class="chart">' + days.map(function(d, i){
        var h = Math.round(vals[i] / max * 85);
        return '<div class="bar"><div class="barbox"><em>' + (vals[i] ? shortMoney(vals[i]) : '') + '</em>' +
            '<div class="col" style="height:' + h + '%" title="' + esc(money(vals[i])) + '"></div></div>' +
            '<span>' + d.getDate() + ' ' + MONTHS[d.getMonth()] + '</span></div>';
    }).join('') + '</div>';
}

/* ---------- sidebar views ---------- */
function showView(id, title){
    $all('.view').forEach(function(v){ v.classList.remove('on'); });
    $('#' + id).classList.add('on');
    var active = null;
    $all('.menu button').forEach(function(b){
        b.classList.toggle('on', b.dataset.view === id);
        if (b.dataset.view === id) active = b;
    });
    $('#ptitle').textContent = title || (active ? active.dataset.title : '');
    $('#side').classList.remove('open');
    window.scrollTo(0, 0);
}
document.addEventListener('click', function(e){
    var b = e.target.closest('[data-view]');
    if (b) {
        if (b.dataset.view === 'v-add' && PAGE === 'seller') resetForm();   // "Add Product" always starts empty
        showView(b.dataset.view, b.dataset.title);
        return;
    }
    if (e.target.closest('#burger')) $('#side').classList.toggle('open');
    if (e.target.closest('[data-logout]')) setTimeout(function(){ location.href = 'login.html'; }, 600);
});

/* =====================================================================
   SELLER
   ===================================================================== */
var mine = [];            // the seller's products
var sellerOrders = [];    // orders that contain the seller's products
var sellerStats = {};
var editing = null;       // id of the product being edited (null = adding a new one)
var ofilter = 'All';      // order status filter
var FILTERS = [['All', 'All'], ['Processing', 'Pending (Processing)'], ['Shipped', 'Shipped'], ['Delivered', 'Delivered'], ['Cancelled', 'Cancelled']];

function loadSeller(){
    Promise.all([api('/seller/products'), api('/seller/orders')]).then(function(res){
        mine = res[0];
        sellerOrders = res[1].orders;
        sellerStats = res[1].stats;
        drawSellerOverview();
        drawMyProducts();
        drawSellerOrders();
    }).catch(function(e){
        if (e.status === 401) { clearSession(); toLogin(); } else fail(e);
    });
}

function pendingCount(list){ return list.filter(function(o){ return o.status === 'Processing'; }).length; }

function drawSellerOverview(){
    var pending = pendingCount(sellerOrders);
    $('#c-orders').textContent = pending;
    $('#sstats').innerHTML =
        statCard('ri-money-dollar-circle-line', 'c1', 'Total revenue', money(sellerStats.revenue)) +
        statCard('ri-shopping-bag-3-line', 'c2', 'Orders received', sellerStats.orders) +
        statCard('ri-time-line', 'c4', 'Pending orders', pending) +
        statCard('ri-t-shirt-line', 'c3', 'Units sold', sellerStats.units) +
        statCard('ri-store-2-line', 'c5', 'My products', sellerStats.products);
    $('#schart').innerHTML = chart(sellerOrders, function(o){ return o.seller_total; });

    var low = mine.filter(function(p){ return p.stock <= 5; });
    $('#slow').innerHTML = low.length ? low.slice(0, 6).map(function(p){
        return '<div class="lowrow"><img src="' + esc(p.img) + '" alt=""><div><b>' + esc(p.name) + '</b><small>' +
            (p.stock <= 0 ? 'Out of stock' : 'Only ' + p.stock + ' left') + '</small></div>' +
            '<button class="abtn" data-edit="' + p.id + '">Restock</button></div>';
    }).join('') : '<p class="dempty">All products are well stocked.</p>';

    $('#srecent').innerHTML = table(['Order', 'Date', 'Customer', 'Your total', 'Status'],
        sellerOrders.slice(0, 5).map(function(o){
            return ['<b>#' + esc(o.order_no) + '</b>', esc(o.date), esc(o.customer), money(o.seller_total), badge(o.status)];
        }));
}

function drawMyProducts(){
    var q = $('#psearch').value.trim();
    var list = q ? mine.filter(function(p){ return contains(p.name, q); }) : mine;
    $('#ptable').innerHTML = table(['Image', 'Product', 'Category', 'Price', 'Stock', 'Actions'],
        list.map(function(p){
            return ['<img src="' + esc(p.img) + '" alt="">',
                '<b>' + esc(p.name) + '</b><small>ID ' + p.id + '</small>',
                esc(CATNAMES[p.cat] || p.cat),
                money(p.price) + (p.old ? '<small><del>' + money(p.old) + '</del></small>' : ''),
                p.stock <= 0 ? '<span style="color:#e11d48;font-weight:700">Out of stock</span>' : p.stock,
                '<button class="abtn" data-edit="' + p.id + '">Edit</button><button class="abtn del" data-delprod="' + p.id + '">Delete</button>'];
        }));
}

function drawSellerOrders(){
    $('#ofilter').innerHTML = FILTERS.map(function(f){
        var n = f[0] === 'All' ? sellerOrders.length : sellerOrders.filter(function(o){ return o.status === f[0]; }).length;
        return '<button class="abtn' + (ofilter === f[0] ? ' on' : '') + '" data-ofilter="' + f[0] + '">' + f[1] + ' (' + n + ')</button>';
    }).join('');
    var list = ofilter === 'All' ? sellerOrders : sellerOrders.filter(function(o){ return o.status === ofilter; });
    $('#otable').innerHTML = table(['Order', 'Date', 'Customer', 'Deliver to', 'Your items', 'Your total', 'Status'],
        list.map(function(o){
            return ['<b>#' + esc(o.order_no) + '</b>', esc(o.date),
                esc(o.customer) + '<small>' + esc(o.phone) + '</small>', esc(o.address),
                itemsHtml(o.items), money(o.seller_total), badge(o.status)];
        }));
}

function resetForm(){
    var f = $('#pform');
    f.reset();
    f.elements.stock.value = 10;
    editing = null;
    $('#pformtitle').textContent = 'Add a new product';
    $('#psave').textContent = 'Add Product';
}

function initSeller(){
    var f = $('#pform');
    f.onsubmit = function(e){
        e.preventDefault();
        var body = {
            name: f.elements.name.value.trim(),
            cat: f.elements.cat.value,
            price: Number(f.elements.price.value),
            old: Number(f.elements.old.value || 0),
            stock: Number(f.elements.stock.value),
            badge: f.elements.badge.value.trim(),
            img: f.elements.img.value.trim(),
            desc: f.elements.desc.value.trim()
        };
        if (body.name.length < 2) return toast('Please enter the product name', 'error');
        if (!(body.price > 0)) return toast('Please enter a valid price', 'error');
        if (isNaN(body.stock) || body.stock < 0) return toast('Stock cannot be negative', 'error');
        if (!/^https?:\/\//.test(body.img)) return toast('Image link must start with http:// or https://', 'error');
        var wasEditing = editing;
        var req = wasEditing ? api('/products/' + wasEditing, 'PUT', body) : api('/products', 'POST', body);
        req.then(function(){
            toast(wasEditing ? 'Product updated' : 'Product added');
            resetForm();
            showView('v-prod');
            loadSeller();
        }).catch(fail);
    };
    $('#pcancel').onclick = function(){ resetForm(); showView('v-prod'); };
    $('#psearch').oninput = drawMyProducts;

    // one listener for the edit / delete / filter buttons (event delegation)
    document.addEventListener('click', function(e){
        var d = e.target.dataset;
        if (d.ofilter) { ofilter = d.ofilter; drawSellerOrders(); }
        if (d.edit) {
            var p = mine.find(function(x){ return x.id === Number(d.edit); });
            if (!p) return;
            editing = p.id;
            f.elements.name.value = p.name;
            f.elements.cat.value = p.cat;
            f.elements.price.value = p.price;
            f.elements.old.value = p.old || 0;
            f.elements.stock.value = p.stock;
            f.elements.badge.value = p.badge || '';
            f.elements.img.value = p.img;
            f.elements.desc.value = p.desc || '';
            $('#pformtitle').textContent = 'Edit product #' + p.id;
            $('#psave').textContent = 'Save changes';
            showView('v-add', 'Edit Product');
        }
        if (d.delprod && confirm('Delete this product? This cannot be undone.')) {
            api('/products/' + d.delprod, 'DELETE').then(function(){
                toast('Product deleted');
                loadSeller();
            }).catch(fail);
        }
    });
    loadSeller();
}

/* =====================================================================
   ADMIN
   ===================================================================== */
var STATUS_LIST = ['Processing', 'Shipped', 'Delivered', 'Cancelled'];
var ROLE_LIST = ['customer', 'seller', 'admin'];
var A = { st: {}, users: [], prods: [], ords: [], msgs: [] };
var afilter = 'All';

function option(value, current){
    return '<option value="' + value + '"' + (value === current ? ' selected' : '') + '>' + value + '</option>';
}

function loadAdmin(){
    Promise.all([api('/admin/stats'), api('/admin/users'), api('/products'), api('/admin/orders'), api('/admin/messages')])
    .then(function(res){
        A = { st: res[0], users: res[1], prods: res[2], ords: res[3], msgs: res[4] };
        drawAdminOverview();
        drawUsers();
        drawAdminProducts();
        drawAdminOrders();
        drawMessages();
    }).catch(function(e){
        if (e.status === 401) { clearSession(); toLogin(); } else fail(e);
    });
}

function drawAdminOverview(){
    var st = A.st;
    $('#c-orders').textContent = st.by_status.Processing || 0;
    $('#c-msgs').textContent = st.messages;
    $('#astats').innerHTML =
        statCard('ri-money-dollar-circle-line', 'c1', 'Total revenue', money(st.revenue)) +
        statCard('ri-shopping-bag-3-line', 'c2', 'Orders', st.orders) +
        statCard('ri-group-line', 'c3', 'Users (' + st.customers + ' customers)', st.users) +
        statCard('ri-store-2-line', 'c4', 'Sellers', st.sellers) +
        statCard('ri-t-shirt-line', 'c5', 'Products', st.products) +
        statCard('ri-mail-line', 'c6', 'Messages', st.messages);
    $('#achart').innerHTML = chart(A.ords, function(o){ return o.total; });
    var total = Math.max(st.orders, 1);
    $('#abreak').innerHTML = STATUS_LIST.map(function(s){
        var n = st.by_status[s] || 0;
        return '<div class="prog"><div class="pl"><span>' + (s === 'Processing' ? 'Pending (Processing)' : s) + '</span><b>' + n + '</b></div>' +
            '<div class="pt"><div class="pf s-' + s.toLowerCase() + '" style="width:' + Math.round(n / total * 100) + '%"></div></div></div>';
    }).join('');
    $('#arecent').innerHTML = table(['Order', 'Date', 'Customer', 'Total', 'Status'], A.ords.slice(0, 5).map(function(o){
        return ['<b>#' + esc(o.order_no) + '</b>', esc(o.date), esc(o.customer), money(o.total), badge(o.status)];
    }));
    $('#anew').innerHTML = A.users.slice(0, 5).map(function(u){
        return '<div class="lowrow"><div><b>' + esc(u.name) + '</b><small style="color:#6b7280">' + esc(u.email) + '</small></div>' +
            '<span class="role ' + esc(u.role) + '">' + esc(u.role) + '</span></div>';
    }).join('');
}

function drawUsers(){
    var q = $('#usearch').value.trim(), r = $('#urole').value;
    var list = A.users.filter(function(u){
        return (!q || contains(u.name, q) || contains(u.email, q)) && (!r || u.role === r);
    });
    $('#utable').innerHTML = table(['Name', 'E-mail', 'Role', 'Joined', 'Action'], list.map(function(u){
        var self = u.email === ME.email;
        return [esc(u.name) + (self ? ' <small>(you)</small>' : ''), esc(u.email),
            self ? '<span class="role admin">admin</span>' : '<select data-roleuser="' + esc(u.id) + '">' + ROLE_LIST.map(function(x){ return option(x, u.role); }).join('') + '</select>',
            esc(u.joined),
            self ? '' : '<button class="abtn del" data-deluser="' + esc(u.id) + '">Delete</button>'];
    }));
}

function drawAdminProducts(){
    var q = $('#apsearch').value.trim();
    var list = A.prods.filter(function(p){ return !q || contains(p.name, q) || contains(p.seller_name || '', q); });
    $('#aptable').innerHTML = table(['Image', 'Product', 'Seller', 'Category', 'Price', 'Stock', 'Action'], list.map(function(p){
        return ['<img src="' + esc(p.img) + '" alt="">', '<b>' + esc(p.name) + '</b><small>ID ' + p.id + '</small>',
            esc(p.seller_name || '-'), esc(CATNAMES[p.cat] || p.cat), money(p.price), p.stock === undefined ? '-' : p.stock,
            '<button class="abtn del" data-adelprod="' + p.id + '">Delete</button>'];
    }));
}

function drawAdminOrders(){
    var q = $('#aosearch').value.trim();
    $('#aofilter').innerHTML = [['All', 'All']].concat(STATUS_LIST.map(function(s){ return [s, s === 'Processing' ? 'Pending (Processing)' : s]; })).map(function(f){
        var n = f[0] === 'All' ? A.ords.length : A.ords.filter(function(o){ return o.status === f[0]; }).length;
        return '<button class="abtn' + (afilter === f[0] ? ' on' : '') + '" data-afilter="' + f[0] + '">' + f[1] + ' (' + n + ')</button>';
    }).join('');
    var list = A.ords.filter(function(o){
        return (afilter === 'All' || o.status === afilter) && (!q || contains(o.order_no, q) || contains(o.customer, q));
    });
    $('#aotable').innerHTML = table(['Order', 'Date', 'Customer', 'Deliver to', 'Items', 'Payment', 'Total', 'Status'], list.map(function(o){
        var statusCell = o.status === 'Cancelled' ? badge(o.status) :
            '<select data-orderstatus="' + esc(o.order_no) + '">' + STATUS_LIST.map(function(s){ return option(s, o.status); }).join('') + '</select>';
        return ['<b>#' + esc(o.order_no) + '</b>', esc(o.date),
            esc(o.customer) + '<small>' + esc(o.phone) + '</small><small>' + esc(o.email) + '</small>', esc(o.address),
            itemsHtml(o.items), esc(o.payment_method), money(o.total), statusCell];
    }));
}

function drawMessages(){
    $('#amsgs').innerHTML = A.msgs.length ? A.msgs.map(function(m){
        return '<div class="msgcard"><div class="mtop"><h4>' + esc(m.subject) + '</h4><small>' + esc(m.date) + '</small></div>' +
            '<small>From ' + esc(m.name) + ' &lt;' + esc(m.email) + '&gt;</small><p>' + esc(m.message) + '</p>' +
            '<button class="abtn del" data-delmsg="' + esc(m.id) + '">Delete</button></div>';
    }).join('') : '<p class="dempty">No messages yet.</p>';
}

function initAdmin(){
    $('#usearch').oninput = drawUsers;
    $('#urole').onchange = drawUsers;
    $('#apsearch').oninput = drawAdminProducts;
    $('#aosearch').oninput = drawAdminOrders;

    // one listener for every button / dropdown of the admin page (event delegation)
    document.addEventListener('click', function(e){
        var d = e.target.dataset;
        if (d.afilter) { afilter = d.afilter; drawAdminOrders(); }
        if (d.deluser && confirm('Delete this user? If it is a seller, their products are deleted too.')) {
            api('/admin/users/' + d.deluser, 'DELETE').then(function(){ toast('User deleted'); loadAdmin(); }).catch(fail);
        }
        if (d.adelprod && confirm('Delete this product?')) {
            api('/products/' + d.adelprod, 'DELETE').then(function(){ toast('Product deleted'); loadAdmin(); }).catch(fail);
        }
        if (d.delmsg && confirm('Delete this message?')) {
            api('/admin/messages/' + d.delmsg, 'DELETE').then(function(){ toast('Message deleted'); loadAdmin(); }).catch(fail);
        }
    });
    document.addEventListener('change', function(e){
        var d = e.target.dataset;
        if (d.roleuser) {
            api('/admin/users/' + d.roleuser + '/role', 'PATCH', { role: e.target.value })
                .then(function(){ toast('Role updated'); loadAdmin(); })
                .catch(function(err){ fail(err); loadAdmin(); });
        }
        if (d.orderstatus) {
            api('/admin/orders/' + d.orderstatus + '/status', 'PATCH', { status: e.target.value })
                .then(function(){ toast('Order status updated'); loadAdmin(); })
                .catch(function(err){ fail(err); loadAdmin(); });
        }
    });
    loadAdmin();
}

/* =====================================================================
   START: ask the server who we are (so a changed role is picked up), then show the right panel
   ===================================================================== */
document.addEventListener('DOMContentLoaded', function(){
    if (!get('sf_token', null)) return toLogin();
    api('/auth/me').then(function(u){
        save('sf_user', u);
        var allowed = PAGE === 'admin' ? u.role === 'admin' : (u.role === 'seller' || u.role === 'admin');
        if (!allowed) {
            toast('You do not have access to this page', 'error');
            setTimeout(function(){ location.href = u.role === 'customer' ? 'homepage.html' : 'login.html'; }, 1300);
            return;
        }
        ME = u;
        $('#wname').textContent = u.name;
        $('#wrole').textContent = u.role;
        $('#wav').textContent = u.name.charAt(0).toUpperCase();
        if (PAGE === 'admin') initAdmin(); else initSeller();
    }).catch(function(e){
        if (e.status === 401) { clearSession(); toLogin(); } else fail(e);
    });
});
})();