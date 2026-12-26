// CloudFront Function attached at viewer-request on the site distribution
// (site.tf). Runtime: cloudfront-js-2.0. It is not Node: no modules, no
// `export`, no network. CloudFront calls the top-level `handler`, so this file
// must keep that name and stay free of anything the runtime lacks. The syntax
// is kept to ES5 plus String.prototype.endsWith, which both runtimes support.
//
// It does two jobs, in one redirect where both apply:
//
//   1. www.<apex> -> <apex>. One canonical host, so search engines and
//      caches see a single site.
//   2. Directory URLs. The site is prerendered with `trailingSlash: 'always'`,
//      so every page is the object `<path>/index.html`. S3 behind Origin
//      Access Control is a plain object store with no index-document logic:
//        /about/  -> rewritten to /about/index.html (no redirect, same URL)
//        /about   -> 301 to /about/ (the canonical form the site links to)
//        /app.css -> untouched (the last segment has a file extension)
//        /.well-known/<anything> -> untouched. Files there are fetched by
//          machines at exact, often extensionless, names (RFC 8615), so a
//          redirect to a trailing slash would turn a real file into a 404.
//          On www. the host is still fixed, with the path kept as it came.
//
// The redirect target is always absolute and built on the Host header.
// A relative Location would turn a request for `//example.org` into a
// protocol-relative redirect off the site; CloudFront only routes hosts that
// are aliases of this distribution, so Host cannot be chosen by an attacker.
//
// Tested by viewer-request.test.mjs (plain `node --test`, no dependencies).

function serializeQuery(querystring) {
    var parts = [];
    for (var key in querystring) {
        var entry = querystring[key];
        // A repeated key arrives as multiValue (which includes the first
        // value); a single one as value. CloudFront leaves both undecoded, so
        // they go back out exactly as they came in.
        var values = entry.multiValue ? entry.multiValue : [entry];
        for (var i = 0; i < values.length; i++) {
            parts.push(values[i].value === '' ? key : key + '=' + values[i].value);
        }
    }
    return parts.length > 0 ? '?' + parts.join('&') : '';
}

function handler(event) {
    var request = event.request;
    var uri = request.uri;
    var host = request.headers.host ? request.headers.host.value : '';

    var isWww = host.indexOf('www.') === 0;
    var canonicalHost = isWww ? host.slice(4) : host;

    // A last path segment with no dot is a page, not a file: it belongs at the
    // trailing-slash URL. An empty last segment means the URI already ends in
    // a slash.
    var lastSegment = uri.slice(uri.lastIndexOf('/') + 1);
    var canonicalUri = lastSegment !== '' && lastSegment.indexOf('.') === -1 ? uri + '/' : uri;

    // Nothing under /.well-known/ is a page: the path is the exact object key.
    var isWellKnown = uri.indexOf('/.well-known/') === 0;
    if (isWellKnown) {
        canonicalUri = uri;
    }

    if (canonicalHost !== '' && (isWww || canonicalUri !== uri)) {
        return {
            statusCode: 301,
            statusDescription: 'Moved Permanently',
            headers: {
                location: {
                    value: 'https://' + canonicalHost + canonicalUri + serializeQuery(request.querystring || {})
                },
                // Browsers cache a 301 indefinitely by default; an hour keeps a
                // mistake here recoverable.
                'cache-control': { value: 'public, max-age=3600' }
            }
        };
    }

    if (!isWellKnown && uri.endsWith('/')) {
        request.uri = uri + 'index.html';
    }

    return request;
}
