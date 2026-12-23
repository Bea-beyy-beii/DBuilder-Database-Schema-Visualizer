# Run with: python serve.py   then open http://localhost:8000
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler

class Handler(SimpleHTTPRequestHandler):
    extensions_map = {**SimpleHTTPRequestHandler.extensions_map,
                      '.js': 'text/javascript', '.mjs': 'text/javascript', '.wasm': 'application/wasm'}
    def end_headers(self):   # MySQL (MariaDB) needs these two headers
        self.send_header('Cross-Origin-Opener-Policy', 'same-origin')
        self.send_header('Cross-Origin-Embedder-Policy', 'credentialless')
        self.send_header('Cache-Control', 'no-store')    # always load your latest files
        super().end_headers()

print('Open http://localhost:8000')
ThreadingHTTPServer(('127.0.0.1', 8000), Handler).serve_forever()