/**
 * What each tutorial's solution must still do, checked by `pnpm verify:tutorials`.
 *
 * Every solution under `tutorials/<slug>/` is installed from the local registry, built, tested
 * and, when it has criteria, run with `fudic spec`. On top of that, the requests listed here are
 * sent to its `fudic preview`. A check names the findings it backs (`'76'` for
 * docs/web/hallazgos-fudic.md, `'CLI-26'` for hallazgos-cli.md), so a green run says which of them
 * still hold in the version that was published.
 *
 * A check:
 *   path        the URL path, with its query string.
 *   request     optional request headers. `'if-none-match': '@etag'` sends the ETag of the
 *               previous response to the same path.
 *   status      the expected status (200 when absent).
 *   contains    strings the body must contain.
 *   absent      strings the body must not contain.
 *   headers     response headers that must contain the given text (lowercase names).
 *   findings    the findings this check backs.
 *
 * @typedef {{ path: string, request?: Record<string, string>, status?: number, contains?: string[],
 *   absent?: string[], headers?: Record<string, string>, findings?: string[] }} Check
 */

/** @type {Record<string, Check[]>} */
export const CHECKS = {
  'first-app': [
    {
      path: '/',
      contains: [
        '<title>My first app</title>',
        '<main><h1>Hello, Fudic</h1><p>This page is painted on the server.</p></main>',
        // A prerendered page carries its whole policy; the header, what a <meta> cannot say.
        `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; `,
      ],
      absent: ['@code', '@name', 'myapp-counter'],
      headers: {
        'content-security-policy': "frame-ancestors 'none'",
        'cross-origin-embedder-policy': 'credentialless',
        'cross-origin-resource-policy': 'same-origin',
      },
      findings: ['128'],
    },
    { path: '/', headers: { 'x-content-type-options': 'nosniff' }, findings: ['95'] },
    {
      path: '/',
      headers: { link: '/assets/inter-tight-wght-400-600-' },
      findings: ['4', 'CLI-23'],
    },
    { path: '/', request: { 'if-none-match': '@etag' }, status: 304, findings: ['107'] },
  ],
  'first-component': [
    {
      path: '/',
      contains: [
        '<h1>Home</h1><myapp-card data-fud-adopt="base p myapp-card">',
        '<template shadowrootmode="open" shadowrootadoptedstylesheets="base p myapp-card">',
        '<div class="card"><p>My first component.</p></div>',
      ],
      absent: ['<script type="module"', 'fudic-main'],
    },
  ],
  editor: [
    {
      path: '/',
      contains: ['<h1>Home</h1>', '<li>One</li>', '<li>Two</li>', '<myapp-card data-fud-adopt="base">'],
    },
  ],
  expressions: [
    {
      path: '/',
      contains: [
        '<p>Hello, Ana.</p><p>Total: €37.50</p><p>In stock</p><p>3 items for Ana</p>',
        '<p>Scores: 5</p><p>Passed: 4</p><p>Best: 10</p><p>Average: 7.2</p><p>First: 7</p>',
        '<p>Above 8: 9</p>',
      ],
      absent: ['<script'],
    },
  ],
  'if-and-foreach': [
    {
      path: '/',
      contains: [
        '<p>Only 3 left.</p>',
        '<li>Buy bread</li>',
        '<li>Call Ana</li>',
        '<li>Write the report</li>',
      ],
      absent: ['Sold out.', 'In stock.', 'Nothing to do.'],
    },
  ],
  props: [
    {
      path: '/',
      contains: [
        '<p class="alert info">Your changes are saved.</p>',
        '<p class="alert danger">Your card has expired.</p>',
        '<myapp-alert data-fud-adopt="base p myapp-alert">',
      ],
    },
  ],
  slots: [
    {
      path: '/',
      contains: [
        '<h1>Plans</h1>',
        '<footer><slot name="footer">No commitment.</slot></footer>',
        '</template> <h2 slot="title">Pro</h2> <p>For teams that ship every day.</p> <p slot="footer">Cancel any time.</p> </myapp-card>',
      ],
    },
  ],
  snippets: [
    {
      path: '/',
      contains: [
        '<dl> <dt>Plan</dt> <dd>Basic</dd> <dt>Users</dt> <dd>Up to 5</dd> <dt>Price</dt> <dd>$9 a month</dd> </dl>',
      ],
      absent: ['@render', '@snippet', '<script type="module"'],
    },
  ],
  'attributes-and-classes': [
    {
      path: '/',
      contains: [
        '<p><a href="/blog/first-post" title="My first post">Read it</a></p>',
        '<button>Save</button><button disabled="">Publish</button>',
        '<li class="task done">Buy bread</li>',
      ],
    },
    {
      path: '/',
      contains: ['<li class="task" style="color: crimson">Write the report</li>', "; style-src-attr 'unsafe-inline'; "],
      findings: ['6'],
    },
  ],
  'spread-and-rest': [
    {
      path: '/',
      contains: [
        '<label>Name <input maxlength="20" placeholder="Ana" required=""></label>',
        '<div class="product"><strong>Keyboard</strong> · $49 Sale </div>',
        '<div class="product"><strong>Mouse</strong> · $19 Sale </div>',
        '<div class="product"><strong>Mouse pad</strong> · $0 Sale </div>',
      ],
      absent: ['K-01', 'p1'],
    },
  ],
  ref: [
    {
      path: '/',
      contains: [
        '<myapp-confirm data-fud-id="0" data-fud-adopt="base button dialog p">',
        '<button type="button">Delete account</button> <dialog><p>Delete your account? This cannot be undone.</p>',
      ],
      absent: ['<dialog ref', '@click'],
    },
  ],
  raw: [
    {
      path: '/',
      contains: [
        '<h1>Home</h1><p>Written by &lt;em&gt;us&lt;/em&gt;.</p>',
        '<div><p>Written by <em>us</em>.</p></div>',
        `; require-trusted-types-for 'script'; trusted-types fudic">`,
      ],
    },
  ],
  await: [
    {
      path: '/',
      contains: [
        '<h1>Dashboard</h1>',
        '<p>87 of 120 users are active.</p>',
        '<p role="alert">The news could not be loaded (404 Not Found).</p>',
      ],
      absent: ['<script'],
    },
  ],
  'safe-urls': [
    {
      path: '/',
      contains: [
        '<p><a href="https://example.com">Ana\'s website</a></p>',
        '<p><a href="about:blank">Luis\'s website</a></p>',
        '<p><a href="/users/javascript:alert(\'hi\')">Luis\'s profile</a></p>',
        '<p><a href="myapp:open">Open in the app</a></p>',
      ],
    },
  ],
  events: [
    {
      path: '/',
      contains: [
        '<h1>Home</h1><myapp-like data-fud-id="0" data-fud-adopt="base button input output p">',
        '<button type="button">Like</button> <p><input maxlength="40" placeholder="Leave a comment"> <output>40</output> left </p>',
      ],
      absent: ['@click', '@input', 'ref="@left"'],
    },
  ],
  delegation: [
    {
      path: '/',
      contains: [
        '<myapp-sizes data-fud-id="0" data-fud-adopt="base button output p ul myapp-sizes">',
        '<li><button type="button">XS</button></li>',
        '<li><button type="button">XL</button></li>',
        '<p>Size: <output>none</output></p>',
      ],
      absent: ['delegate:', '@click'],
    },
  ],
  'event-bus': [
    {
      path: '/',
      contains: [
        '<myapp-cart data-fud-id="0" data-fud-adopt="base output p">',
        '<p>Cart: <output>0</output></p>',
        '<button type="button">Add to cart</button>',
        '<script type="application/json" id="fud-bus">{"myapp-product":["myapp-cart"]}</script>',
      ],
      absent: ['bus:cart-add', 'emit('],
    },
  ],
  'route-events': [
    {
      path: '/',
      contains: [
        '<h1>Home</h1><p> <button type="button">Click me</button> <output>0</output> </p>',
        '<myapp-search data-fud-id="1" data-fud-adopt="base button input p">',
        '<p><input type="search" placeholder="Search"> <button type="button">Search</button></p>',
      ],
      absent: ['@click', '@change'],
    },
  ],
  signals: [
    {
      path: '/',
      contains: [
        '<myapp-counter data-fud-id="0" data-fud-adopt="base button output p">',
        '<p><button type="button">+1</button> <output>0</output></p><p>Double: 0</p>',
      ],
      absent: ['@click', '@count'],
    },
  ],
  'signal-store': [
    {
      path: '/',
      contains: [
        '<myapp-product data-fud-id="1" data-fud-adopt="base button p">',
        '<p>Coffee beans</p> <button type="button">Add to cart</button> <p>Items in your cart: 0</p>',
        '<p>Green tea</p> <button type="button">Add to cart</button> <p>Items in your cart: 0</p>',
      ],
    },
    {
      path: '/',
      contains: [
        '<h1>Home</h1><myapp-badge data-fud-id="0" data-fud-adopt="base p">',
        '<p>Cart (0)</p>',
        '<script type="application/json" id="fud-bus">{"myapp-product":["myapp-badge"],"myapp-badge":["myapp-product"]}</script>',
      ],
      findings: ['68'],
    },
  ],
  'signal-props': [
    {
      path: '/',
      contains: [
        '<p><button type="button">+1</button> The parent has 0 </p>',
        '<myapp-display data-fud-id="1" data-fud-adopt="base button p">',
        '<p>The child sees 0, and its double is 0</p> <button type="button">Reset</button>',
      ],
      absent: ['.value='],
    },
  ],
  'route-signals': [
    {
      path: '/',
      contains: [
        '<main><h1>Home</h1><p>You have been here for 0 s.</p><p><button type="button">Add a task</button></p>',
        '<li>Buy bread</li>',
        '<script type="application/json" id="fud-eager">["index"]</script>',
      ],
      absent: ['That is a busy day.', '@foreach'],
    },
  ],
  lifecycle: [
    {
      path: '/',
      contains: [
        '<myapp-later data-fud-id="1" data-fud-adopt="base button">',
        '<button type="button">Wake me up (0)</button>',
        '<myapp-width data-fud-id="2" data-fud-adopt="base output p myapp-width">',
        '<p>This box is <output>0</output> px wide.</p>',
        '<script type="application/json" id="fud-eager">["myapp-width"]</script>',
      ],
    },
  ],
  hydration: [
    {
      path: '/',
      contains: [
        '<myapp-note data-fud-adopt="base p">',
        '<p>This note is plain HTML and CSS.</p>',
        '<myapp-counter data-fud-id="0" data-fud-adopt="base button">',
        '<button type="button">Count: 10</button>',
        '<p style="height: 150vh">Scroll down.</p><myapp-likes data-fud-id="1" data-fud-adopt="base button">',
        '<script type="application/json" id="fud-state">[[0,0,0],[]]</script>',
      ],
      absent: ['id="fud-eager"'],
    },
    { path: '/fudic-sw.js', headers: { 'service-worker-allowed': '/' } },
  ],
  'client-components': [
    {
      path: '/',
      contains: [
        '<ul> <!----> <li><myapp-item data-fud-id="1" data-fud-adopt="base button"><template shadowrootmode="open" shadowrootadoptedstylesheets="base button"> <button type="button">First · 0</button> </template></myapp-item></li> <!----> </ul>',
        '<script type="application/json" id="fud-state">[[0,0,1],["First"]]</script>',
      ],
      absent: ['Item 2'],
    },
  ],
  'scoped-styles': [
    {
      path: '/',
      contains: [
        '.label{text-decoration:underline;}',
        '<style type="module" specifier="myapp-badge">:host{display:inline-block;}.label{padding:0.125rem 0.5rem;border-radius:1rem;color:white;background:var(--badge-color, rebeccapurple);}</style>',
        '<h1>Home</h1><p class="label">A label of the page</p><p><myapp-badge data-fud-adopt="base myapp-badge">',
        '<myapp-badge data-fud-adopt="base myapp-badge" style="--badge-color: seagreen"><template shadowrootmode="open" shadowrootadoptedstylesheets="base myapp-badge"><span class="label"><slot></slot></span></template>Done</myapp-badge>',
      ],
    },
  ],
  'global-styles': [
    {
      path: '/',
      contains: [
        '--brand:darkorange;}',
        '.promo{--brand:seagreen;}',
        '<style type="module" specifier="theme">.muted{color:gray;font-size:0.875rem;}</style>',
        '<style type="module" specifier="panel">.panel{background:lightyellow;}</style>',
        '<h1>Home</h1><myapp-card data-fud-adopt="base theme p panel myapp-card">',
        '<div class="card panel"><p><slot></slot></p><p class="muted">Styled by theme.css</p></div>',
        '<div class="promo"> <myapp-card data-fud-adopt="base theme p panel myapp-card">',
      ],
      absent: ['--brand:purple'],
    },
  ],
  'style-guide': [
    {
      path: '/',
      contains: [
        '<link rel="icon" href="/assets/favicon-',
        '--guide-accent:light-dark(#0f766e, #5eead4);',
        '--guide-focus:light-dark(#0f766e, #5eead4);',
        'border-bottom:2px solid var(--guide-line);border-radius:0',
        '<h1>Home</h1><p>A paragraph with <a href="/">a link</a>.</p><p><label>Name <input name="name"></label></p><p><button type="button">Save</button></p>',
      ],
      absent: ['woff2', 'border:1px solid var(--guide-line);border-radius:var(--guide-radius-md)'],
    },
  ],
  'pages-and-layout': [
    {
      path: '/about',
      contains: [
        '<title>About</title><meta name="description" content="Who we are."></head>',
        '<header> <nav> <a href="/">Home</a> <a href="/about">About</a> </nav> </header>',
        '<main><h1>About</h1><p>We build small apps with Fudic.</p></main> <aside> <p>Write to us at hello@example.com.</p> </aside>',
      ],
    },
    { path: '/', contains: ['<main><h1>Home</h1></main> <aside></aside>'] },
    { path: '/docs/intro', contains: ['<main><h1>Intro</h1></main> <aside> <p>Start here.</p> </aside>'] },
    { path: '/docs', status: 404 },
  ],
  'dynamic-routes': [
    { path: '/blog/hello', contains: ['<title>Hello, world</title>', '<main><h1>Hello, world</h1></main>'] },
    { path: '/blog/routing', contains: ['<main><h1>Routing by folders</h1></main>'] },
    { path: '/blog/new', contains: ['<main><h1>New</h1></main>'] },
    { path: '/blog/nope', status: 404 },
    { path: '/blog/a/b', status: 404 },
  ],
  'error-page': [
    {
      path: '/team',
      request: { referer: 'http://localhost:4399/about' },
      status: 404,
      contains: ['<main><h1>404 · Not Found</h1> <p><a href="/about">Back</a></p>'],
    },
    { path: '/team', status: 404, contains: ['<main><h1>404 · Not Found</h1> <p><a href="/">Home</a></p>'] },
    {
      path: '/admin',
      status: 403,
      contains: ['<h1>403 · Forbidden</h1> <p>Only editors can open this page.</p>'],
    },
    {
      path: '/team',
      request: { accept: '*/*' },
      status: 404,
      contains: ['<h1>404 · Not Found</h1>'],
      absent: ['Cannot GET'],
      findings: ['80'],
    },
    {
      path: '/team',
      request: { accept: 'application/json' },
      status: 404,
      contains: ['{"status":404,"title":"Not Found"}'],
      headers: { 'content-type': 'application/problem+json' },
      findings: ['80'],
    },
  ],
  'route-data': [
    {
      path: '/blog',
      contains: [
        '<header><a href="/">My app</a> › Blog</header>',
        '<li>Hello, world <a href="/blog?tag=news">news</a></li>',
        '<li>Your own error page <a href="/blog?tag=guides">guides</a></li>',
      ],
    },
    {
      path: '/blog?tag=guides',
      contains: ['<header><a href="/">My app</a> › Blog: guides</header>', '<main><h1>Blog: guides</h1>'],
      absent: ['Hello, world'],
    },
    { path: '/blog?tag=nothing', contains: ['<li>No posts with that tag.</li>'] },
    { path: '/', contains: ['<header><a href="/">My app</a> › Home</header>'] },
  ],
  'alternate-layouts': [
    {
      path: '/guide',
      contains: [
        '<title>Guide</title>',
        '<body> <myapp-frame data-fud-adopt="base myapp-frame">',
        '<nav><slot name="nav"></slot></nav> <div><slot name="content"></slot></div>',
        '<a href="/guide" slot="nav">Guide</a> <a href="/" slot="nav">Home</a>',
        '<h1 slot="content">Guide</h1><p slot="content">Every page of the guide shares this frame.</p>',
      ],
    },
    { path: '/guide/install', contains: ['<a href="/" slot="nav">Home</a>  <h1 slot="content">Install</h1>'] },
    { path: '/', contains: ['<main><div class="welcome">'], absent: ['myapp-frame'] },
  ],
  'slow-pages': [
    {
      path: '/report',
      contains: ['<title>Report</title>', '<main><h1>Report</h1><p>1234 sales this month.</p></main>'],
    },
  ],
  'page-maps': [
    {
      path: '/',
      contains: [
        '<myapp-counter data-fud-id="0" data-fud-adopt="base button output">',
        '<output>1</output>',
        '<myapp-counter data-fud-id="1"',
        '<output>10</output>',
        '<myapp-panel data-fud-id="2" data-fud-adopt="base button p">',
        '<p>Visits today <button type="button">Hide</button></p>',
        '<myapp-counter data-fud-id="3"',
        '<script type="application/json" id="fud-state">[[0,1,2,4,5],[1,10,"Visits today",100,100]]</script>',
        '<script type="application/json" id="fud-tree">{"myapp-panel":["myapp-counter"]}</script>',
      ],
    },
  ],
  'early-hints': [
    {
      path: '/report',
      contains: ['<main><h1>Report</h1><p>1234 sales this month.</p></main>'],
      headers: { link: '/assets/inter-tight-wght-400-600-' },
    },
    { path: '/report', headers: { link: 'rel=preload; as=font; type="font/woff2"; crossorigin' } },
    {
      path: '/',
      headers: { link: 'crossorigin, </fudic-main-' },
    },
    {
      path: '/',
      headers: { link: '/core/hydrate.js>; rel=modulepreload, </_fudic/' },
    },
    {
      path: '/',
      headers: { link: '/core/start.js>; rel=modulepreload; fetchpriority=low' },
    },
  ],
  'first-form': [
    {
      path: '/',
      contains: [
        '<h1>Contact</h1><form novalidate="">',
        '<input id="name" type="text" aria-describedby="fud-e-contactForm-name"> <small id="fud-e-contactForm-name"></small>',
        '<input id="email" type="email" aria-describedby="fud-e-contactForm-email"> <small id="fud-e-contactForm-email"></small>',
      ],
      absent: ['control=', 'error='],
    },
  ],
  validation: [
    {
      path: '/',
      contains: [
        '<h1>Sign up</h1><form aria-describedby="fud-s-signupForm" novalidate="">',
        '<input id="age" type="number" aria-describedby="fud-e-signupForm-age">',
        '<div id="fud-s-signupForm" aria-live="polite"></div> <button type="submit">Sign up</button> </form>',
      ],
      findings: ['73'],
    },
  ],
  submitting: [
    {
      path: '/',
      contains: [
        '<h1>Newsletter</h1><form novalidate="">',
        '<input id="email" type="email" aria-describedby="fud-e-subscribeForm-email">',
      ],
    },
    { path: '/thanks', contains: ['<h1>Thanks</h1>'] },
  ],
  'edit-form': [
    {
      path: '/contacts/1',
      contains: [
        '<input id="name" aria-describedby="fud-e-contactForm-name" value="Ada">',
        '<input id="email" type="email" aria-describedby="fud-e-contactForm-email" value="ada@example.com">',
      ],
    },
    { path: '/contacts/2/details', contains: ['<p>Customer since 2025</p>', 'value="Linus"'] },
    { path: '/contacts/9', status: 404 },
  ],
  'file-upload': [
    {
      path: '/',
      contains: [
        '<input id="docs" type="file" multiple="" aria-describedby="fud-e-attachForm-docs" accept="application/pdf">',
      ],
    },
  ],
  'form-events': [
    {
      path: '/',
      contains: [
        '<h1>Newsletter</h1><form novalidate="">',
        '<input id="email" type="email" aria-describedby="fud-e-subscribeForm-email">',
        '</form><p role="status"></p>',
      ],
    },
  ],
  'form-control': [
    {
      path: '/',
      contains: [
        '<label for="alias">Alias</label> <myapp-input data-fud-id="1" data-fud-adopt="base input myapp-input" id="alias" aria-describedby="fud-e-profileForm-alias">',
        '<template shadowrootmode="open" shadowrootdelegatesfocus shadowrootreferencetarget="field" shadowrootadoptedstylesheets="base input myapp-input">',
        '<input id="field" type="text">',
        '<script type="application/json" id="fud-eager">["myapp-input","index"]</script>',
      ],
      absent: ['formassociated'],
    },
  ],
  'custom-rules': [
    {
      path: '/',
      contains: [
        '<h1>Sign up</h1><form novalidate="">',
        '<input id="alias" type="text" aria-describedby="fud-e-signupForm-alias"> <!----> <small id="fud-e-signupForm-alias"></small>',
      ],
      absent: ['Checking…'],
    },
  ],
  'server-functions': [
    {
      path: '/',
      contains: ['<h1>Home</h1><input aria-label="Name"><button type="button">Greet</button><p></p>'],
    },
    {
      path: '/_fudic/fn/routes/index/greet?name=Ana',
      request: { 'fud-sig': '3bc1f111' },
      contains: ['Hello, Ana!'],
      headers: { 'content-type': 'application/fud+bin' },
    },
    {
      path: '/_fudic/fn/routes/index/greet?name=',
      request: { 'fud-sig': '3bc1f111' },
      status: 400,
      contains: ['Write a name.'],
    },
  ],
  task: [
    {
      path: '/',
      contains: [
        '<input aria-label="Shop name"><button type="button">Save</button><p>Current name: none</p><p role="alert"></p>',
      ],
      absent: ['Saving…', '<button type="button" disabled'],
    },
  ],
  'json-api': [
    {
      path: '/_fudic/fn/routes/index/products?q=tea',
      contains: ['[{"id":1,"name":"Green tea","price":4.5},{"id":2,"name":"Black tea","price":3.9}]'],
      headers: { 'content-type': 'application/json' },
    },
    {
      path: '/_fudic/fn/routes/index/products',
      status: 400,
      contains: ['{"status":400,"title":"Bad Request","detail":"argument q is missing"}'],
      headers: { 'content-type': 'application/problem+json' },
    },
    { path: '/_fudic/fn/routes/index/addProduct', status: 405 },
  ],
  'server-types': [
    {
      path: '/',
      contains: [
        '<h1>Orders</h1><ul> <!----> <li> #1 Green tea: on its way <!----> </li>',
        '<li> #2 Coffee: waiting <!----> <small>Gift wrap</small> <!----> </li>',
      ],
    },
  ],
  middlewares: [
    {
      path: '/',
      contains: [
        '<h1>Home</h1><button type="button">Read the secret</button><button type="button">Sign in as Ana</button><p></p><p role="alert"></p>',
      ],
    },
    {
      path: '/_fudic/fn/routes/index/secret',
      request: { 'fud-sig': '0901470f' },
      status: 401,
      contains: ['Sign in first.'],
      absent: ['The code is 42'],
    },
    {
      path: '/_fudic/fn/routes/index/secret',
      request: { 'fud-sig': '0901470f', cookie: 'session=Ana' },
      contains: ['The code is 42, Ana.'],
      headers: { 'cache-control': 'private, no-store' },
    },
  ],
  pipes: [
    {
      path: '/',
      contains: [
        '<title>Pipes in five minutes</title>',
        '<h1>Pipes in five minutes</h1><p><span class="avatar">AL</span> By ada lovelace, on November 26, 2026</p><p>Tags: views, server, and i18n</p>',
      ],
    },
  ],
  session: [
    { path: '/', contains: ['<h1>Home</h1> <p>Nobody is signed in.</p>'] },
    {
      path: '/',
      request: { cookie: 'session=Ana' },
      contains: ['<h1>Home</h1> <p>Hello, Ana.</p>'],
      headers: { 'cache-control': 'private, no-store' },
    },
    {
      path: '/_fudic/data/',
      request: { cookie: 'session=Luis' },
      contains: ['Luis'],
      headers: { 'cache-control': 'private, no-store' },
    },
  ],
  'live-search': [
    {
      path: '/',
      contains: [
        '<h1>Shop</h1><input type="search" aria-label="Search"><p aria-live="polite"></p>',
        '<li>Green tea</li> <!----> <li>Black tea</li> <!----> <li>Coffee</li> <!----> <li>Mate</li>',
        '<script type="application/json" id="fud-data">[[[1,"Green tea"],[2,"Black tea"],[3,"Coffee"],[4,"Mate"]]]',
      ],
      findings: ['82'],
    },
    {
      path: '/_fudic/fn/routes/index/search?q=tea',
      request: { 'fud-sig': '04f5593b' },
      contains: ['Green tea', 'Black tea'],
      absent: ['Coffee', 'Mate'],
    },
  ],
  'production-server': [
    { path: '/', contains: ['<h1>Home</h1><p>Rendered by the server at 20'] },
    { path: '/about', contains: ['<h1>About</h1>'] },
    { path: '/nope', status: 404, contains: ['<title>404 Not Found</title>'] },
  ],
  services: [
    {
      path: '/',
      contains: [
        '<h1>Home</h1><myapp-product data-fud-id="0" data-fud-adopt="base button p">',
        '<p>Coffee beans</p> <button type="button">Add to cart</button> <p>Items in your cart: 0</p>',
        '<p>Green tea</p> <button type="button">Add to cart</button> <p>Items in your cart: 0</p>',
      ],
    },
  ],
  providers: [
    {
      path: '/',
      contains: [
        '<myapp-shop data-fud-adopt="base p" data-fud-ioc="1">',
        '<myapp-shop data-fud-adopt="base p" data-fud-ioc="2">',
        '<script type="application/json" id="fud-ioc">[[-1,0,0],["","myapp-shop","myapp-shop"]]</script>',
        '<myapp-product data-fud-id="3" data-fud-adopt="base button p">',
      ],
      absent: ['<myapp-shop data-fud-id'],
    },
  ],
  'server-di': [
    {
      path: '/?user=Ana',
      contains: [
        '<p>Hello, Ana.</p> <button type="button">Wave</button>',
        '<script type="application/json" id="fud-di">{"user":"Ana"}</script>',
      ],
      absent: ['id="fud-ioc"'],
    },
    { path: '/?user=Luis', contains: ['<p>Hello, Luis.</p>'] },
    { path: '/', contains: ['<p>Hello, guest.</p>'] },
  ],
  'two-languages': [
    // The first language is at the root and does not redirect, whatever the browser prefers.
    {
      path: '/',
      request: { 'accept-language': 'es' },
      contains: ['<html lang="en">', '<h1>Welcome to the shop</h1>'],
      findings: ['CLI-29'],
    },
    {
      path: '/es',
      contains: [
        '<html lang="es">',
        '<link rel="canonical" href="https://example.com/es">',
        '<link rel="alternate" hreflang="en" href="https://example.com/">',
        '<title>Inicio</title>',
        '<p translate="no">Sunrise Coffee</p><h1>Te damos la bienvenida a la tienda</h1>',
        '<p>Hola, <b>Ana</b>. Hoy tenemos café recién hecho.</p>',
        '<input type="search" placeholder="Busca en la tienda">',
      ],
      findings: ['CLI-29', 'CLI-30'],
    },
  ],
  'localized-urls': [
    {
      path: '/es/about',
      contains: [
        '<html lang="es">',
        '<title>Quiénes somos</title>',
        '<nav><a href="/es">Inicio</a> · <a href="/es/about">Quiénes somos</a></nav>',
        '<p translate="no"><a href="/es" lang="es">Español</a> · <a href="/" lang="en">English</a></p>',
        '<h1>Quiénes somos</h1>',
      ],
      findings: ['CLI-29'],
    },
    // Without a prefix it is the first language, and nobody is redirected.
    {
      path: '/about',
      request: { 'accept-language': 'es-MX,es;q=0.9' },
      contains: ['<html lang="en">', '<nav><a href="/">Home</a> · <a href="/about">About us</a></nav>'],
    },
    { path: '/en/about', status: 404 },
  ],
  'plurals-and-formats': [
    {
      path: '/',
      contains: [
        '<p><strong>Your cart</strong></p> <button type="button">Add a coffee</button> <p>The cart is empty</p><p>Total: €0.00</p>',
      ],
    },
    {
      path: '/es',
      contains: [
        '<html lang="es">',
        '<h1>Inicio</h1>',
        '<p><strong>Tu carrito</strong></p> <button type="button">Añadir un café</button> <p>El carrito está vacío</p><p>Total: 0,00',
      ],
      absent: ['Your cart'],
      findings: ['CLI-29'],
    },
  ],
  'service-worker': [
    {
      path: '/about',
      contains: ['<title>About</title>', '<main><h1>About us</h1></main>', ' src="/fudic-boot-'],
    },
    {
      path: '/fudic-sw.js',
      headers: {
        'service-worker-allowed': '/',
        'content-security-policy': "script-src 'self' 'unsafe-eval'",
        'cache-control': 'no-cache',
      },
    },
    {
      path: '/fudic-routes.json',
      contains: ['{"pattern":"/about","mode":"ssg","deps":['],
    },
  ],
  offline: [
    { path: '/news', contains: ['<main><h1>News</h1><p>Data from the server at '] },
    { path: '/live', contains: ['<main><h1>Live</h1><p>Data from the server at '] },
    {
      path: '/fudic-routes.json',
      contains: [
        // Between them, the chunks each page needs, one of them named with a hash.
        '{"pattern":"/live","mode":"sw","deps":[',
        '"_layout"],"dataPolicy":{"policy":"network-first","ttl":null}',
        '{"pattern":"/news","mode":"sw","deps":[',
        '"_layout"],"dataPolicy":{"policy":"cache-first","ttl":10000}',
      ],
    },
    { path: '/_fudic/data/news', headers: { 'content-type': 'application/fud+frames' } },
    {
      path: '/fudic-sw.js',
      headers: { 'content-security-policy': "script-src 'self' 'unsafe-eval'" },
    },
  ],
  isomorphic: [
    {
      path: '/',
      contains: [
        '<main><h1>Home</h1><myapp-counter data-fud-id="0" data-fud-adopt="base button p"><template shadowrootmode="open" shadowrootadoptedstylesheets="base button p"> <button type="button">1 · 2</button> <p>Window: 0px</p> </template></myapp-counter></main>',
        '<title>Home</title>',
      ],
    },
    { path: '/fudic-routes.json', contains: ['{"pattern":"/","mode":"ssg"'] },
    { path: '/fudic-sw.js', headers: { 'service-worker-allowed': '/' } },
  ],
  'security-headers': [
    {
      path: '/',
      headers: {
        'referrer-policy': 'strict-origin-when-cross-origin',
        'cross-origin-opener-policy': 'same-origin',
        'cross-origin-embedder-policy': 'credentialless',
        'cross-origin-resource-policy': 'same-origin',
      },
      findings: ['128'],
    },
    { path: '/', headers: { 'x-content-type-options': 'nosniff' }, findings: ['95'] },
    { path: '/', headers: { 'permissions-policy': 'camera=(), geolocation=()' }, findings: ['96'] },
  ],
  observatory: [
    {
      path: '/',
      // As the tunnel asks: over HTTPS, for its own host. To `localhost` itself no HSTS goes (finding 143).
      request: { 'x-forwarded-proto': 'https', 'x-forwarded-host': 'tutorial.trycloudflare.com' },
      headers: { 'strict-transport-security': 'max-age=63072000; includeSubDomains; preload' },
      findings: ['95'],
    },
  ],
  csp: [
    {
      path: '/',
      contains: [
        `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'self' 'sha256-`,
        "; style-src-attr 'unsafe-inline'; ",
        "; form-action 'self'; ",
      ],
      headers: { 'content-security-policy': "script-src 'self' 'sha256-" },
      findings: ['128'],
    },
    { path: '/', headers: { 'content-security-policy': "frame-ancestors 'none'" }, findings: ['128'] },
    {
      path: '/',
      contains: ['</div><script type="module" src="/hello.js"></script></main>'],
      absent: ['nonce=', 'integrity=', "'strict-dynamic'", 'fudic.trusted-types'],
      findings: ['107'],
    },
    { path: '/', request: { 'if-none-match': '@etag' }, status: 304, findings: ['107'] },
  ],
  'trusted-types': [
    {
      path: '/',
      contains: [
        '<myapp-notice data-fud-id="0" data-fud-adopt="base button p">',
        `; require-trusted-types-for 'script'; trusted-types fudic">`,
      ],
      absent: ['Saved <b>3</b> changes'],
    },
  ],
  caching: [
    {
      path: '/',
      contains: ['<link rel="icon" href="/assets/favicon-S0ocaqQO.svg">', '<main><h1>Home</h1></main>'],
      headers: { etag: '"' },
    },
    {
      path: '/assets/favicon-S0ocaqQO.svg',
      headers: { 'cache-control': 'public, max-age=31536000, immutable', 'x-content-type-options': 'nosniff' },
      findings: ['5', 'CLI-9', '95'],
    },
    {
      path: '/assets/inter-tight-wght-400-600-2y8XCkcG.woff2',
      headers: { 'cache-control': 'public, max-age=31536000, immutable' },
      findings: ['5', 'CLI-9'],
    },
    { path: '/prices.json', contains: ['"coffee": 1.2'], headers: { 'cache-control': 'public, max-age=300' } },
    { path: '/prices.json', request: { 'if-none-match': '@etag' }, status: 304 },
  ],
  lighthouse: [
    {
      path: '/',
      contains: [
        '<meta name="description" content="Fresh coffee every morning, roasted in the shop.">',
        '<img src="/coffee.svg" alt="A cup of coffee seen from above" width="1200" height="800">',
        '<a href="/menu">See the menu</a>',
      ],
      headers: { link: '</assets/inter-tight-wght-400-600-2y8XCkcG.woff2>; rel=preload; as=font' },
      findings: ['CLI-23'],
    },
    { path: '/menu', contains: ['<title>Menu</title>', '<h1>Menu</h1>'] },
    { path: '/coffee.svg', headers: { 'content-type': 'image/svg+xml' } },
  ],
  baseline: [
    {
      path: '/',
      contains: [
        '<myapp-note data-fud-adopt="base label textarea myapp-note">',
        '@starting-style{:host{opacity:0;}}',
        '@supports (field-sizing:content){textarea{field-sizing:content;}}',
      ],
    },
  ],
  workspace: [
    {
      path: '/',
      contains: [
        '<p>Green tea <ui-badge data-fud-adopt="base ui-badge"><template shadowrootmode="open" shadowrootadoptedstylesheets="base ui-badge"><slot></slot></template>New</ui-badge></p>',
        'background:#146c2e',
        'src:url(/assets/inter-tight-wght-400-600-2y8XCkcG.woff2)',
      ],
      absent: ['./@shop/brand'],
      findings: ['127'],
    },
    {
      path: '/admin/',
      contains: [
        '<title>Admin</title>',
        '<p>Orders <ui-badge data-fud-adopt="base ui-badge"><template shadowrootmode="open" shadowrootadoptedstylesheets="base ui-badge"><slot></slot></template>3</ui-badge></p>',
        'src:url(/admin/assets/inter-tight-wght-400-600-2y8XCkcG.woff2)',
      ],
      findings: ['127'],
    },
    { path: '/admin/assets/inter-tight-wght-400-600-2y8XCkcG.woff2', headers: { 'content-type': 'font/woff2' } },
  ],
  'page-tests': [
    {
      path: '/about',
      contains: [
        '<title>About us</title>',
        '<a href="/">Home</a> <a href="/about">About</a>',
        '<p class="notice">NEW BOOKS EVERY WEEK</p>',
      ],
    },
    { path: '/nope', status: 404, contains: ['<h1>404</h1>'] },
  ],
  'load-tests': [
    {
      path: '/books',
      contains: ['<li>The Hobbit</li>', '<li>Dune</li>', '<li>Emma</li>', '<p>Best seller of the week: Dune</p>'],
    },
  ],
  'function-tests': [
    {
      path: '/',
      contains: ['<button type="button">Read the secret</button><p></p><p role="alert"></p>'],
    },
  ],
  'form-tests': [
    {
      path: '/',
      contains: [
        '<title>Sign up</title>',
        '<label for="alias">Alias</label> <input id="alias" type="text" aria-describedby="fud-e-signupForm-alias"> <small id="fud-e-signupForm-alias"></small>',
      ],
    },
  ],
  'custom-terms': [
    { path: '/', contains: ['<h1>Home</h1>'] },
  ],
  showcase: [
    {
      path: '/showcase/myapp-badge',
      contains: [
        '<h2>base</h2> <myapp-badge data-fud-adopt="base myapp-badge"><template shadowrootmode="open" shadowrootadoptedstylesheets="base myapp-badge"> <span class="badge info">New</span>',
        '<span class="badge warning">Few left</span>',
        '<h2>sold-out</h2>',
        '<span class="badge warning">Sold out</span>',
      ],
    },
    { path: '/showcase', contains: ['<li><a href="/showcase/myapp-badge">myapp-badge</a></li>'] },
  ],
  'user-flows': [
    { path: '/', contains: ['<h1>Home</h1><button type="button">Sign in as Ana</button>'] },
    { path: '/account', contains: ['<h1>You are not signed in.</h1>'] },
    { path: '/account', request: { cookie: 'session=Ana' }, contains: ['<h1>Hello, Ana.</h1>'] },
  ],
  history: [
    { path: '/', contains: ['<h1>Home</h1>'] },
  ],
  mcp: [
    { path: '/', contains: ['<h1>Home</h1>'] },
  ],
};

/**
 * Findings backed by a solution's own `fudic test` or `fudic spec`, not by a request: the tutorial
 * writes the test that would fail without the fix.
 *
 * @type {Record<string, string[]>}
 */
export const BACKED_BY_TESTS = {
  'signal-props': ['70'],
  'page-tests': ['102'],
  'load-tests': ['103', '106'],
  'form-tests': ['104'],
  'custom-terms': ['105'],
};
