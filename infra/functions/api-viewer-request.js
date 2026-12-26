// CloudFront Function attached at viewer-request on the /api/* behavior of the
// site distribution (inquiry.tf, site.tf). Runtime: cloudfront-js-2.0. It is
// not Node: no modules, no `export`, no network. CloudFront calls the
// top-level `handler`, so this file must keep that name. The syntax is kept
// to ES5.
//
// It does one job: tell the inquiry function who is asking, in a header a
// visitor cannot choose.
//
//   True-Client-IP: <event.viewer.ip>
//
// `event.viewer.ip` is the address of the connection CloudFront accepted
// (CloudFront Developer Guide, "CloudFront Functions event structure"), not
// anything the request says about itself. The header is assigned as a whole
// new entry, so a value the visitor sent under the same name, repeated or
// not, is replaced and never appended to. The name and the assignment are
// AWS's own example ("Add a true client IP header to a CloudFront Functions
// viewer request event").
//
// The function's rate limit is keyed on this header and on nothing else
// (api/src/clientAddress.ts). So this function must stay attached to /api/*:
// detached, the behavior forwards whatever True-Client-IP a visitor sends
// and the limit can be dodged by changing it on every request.
//
// It also drops any CloudFront-Viewer-Address the request carries. Nothing
// reads that header here, and removing it keeps a visitor-written value from
// reaching the function under a name that looks like CloudFront's.
//
// Nothing else is touched: not the path, not the host. In particular this is
// not the pages' function (viewer-request.js), whose redirects would turn a
// POST into a GET.
//
// Tested by api-viewer-request.test.mjs (plain `node --test`, no dependencies).

function handler(event) {
    var request = event.request;

    delete request.headers['cloudfront-viewer-address'];
    request.headers['true-client-ip'] = { value: event.viewer.ip };

    return request;
}
