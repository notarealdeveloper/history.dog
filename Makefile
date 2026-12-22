WRANGLER ?= npx --yes wrangler@4.176.0
PORT ?= 8080
OPEN ?= $(if $(filter Darwin,$(shell uname -s)),open,xdg-open)

.PHONY: preview deploy check wiki-preview wiki-export
preview: screenshots web-book
	python3 -m http.server $(PORT) --bind 127.0.0.1 --directory site

wiki-preview: archive web-book
	$(WRANGLER) dev --local --infer-origin-from-routes=false --ip 127.0.0.1 --port $(PORT)

wiki-export:
	python3 -I deploy/export_wiki.py

deploy: archive web-book
	$(WRANGLER) deploy

check: web-book
	@set -e; cd site; for file in index.html order.html print/*.pdf print/manifest.json *.json *.pdf *.js *.css *.svg plates/* fonts/* comics/*.png wiki/*.html; do \
		path=$$file; if [ "$$file" = index.html ]; then path=; fi; \
		curl --location --fail --silent --show-error --retry 2 "https://history.dog/$$path" | cmp - "$$file"; \
		echo "Verified $$file"; \
	done
	@curl --fail --silent --show-error --retry 2 https://history.dog/api/wiki | \
		python3 -c 'import json,sys; assert list(json.load(sys.stdin)["family"]) == list(json.load(open("book/family.json")))'
	@echo "Verified live encyclopedia article order"
	@curl --fail --silent --show-error --retry 2 https://history.dog/api/wiki/papers/story/call/history | \
		python3 -c 'import json,sys; h=json.load(sys.stdin); assert h["version"] == h["items"][0]["version"] >= 1'
	@echo "Verified live family papers history"
	@curl --fail --silent --show-error --retry 2 https://history.dog/api/wiki/orders | \
		python3 -c 'import json,sys; assert json.load(sys.stdin)["edition"] == json.load(open("site/print/manifest.json"))["version"]'
	@echo "Verified live print catalog"

.PHONY: db
db:
	@printf '%s\n' '{"version":1,"kind":"website","title":"From The Hancock Mahan Clegg Myles Wilkes Tillotson Family Archive","path":"site/index.html","url":"https://history.dog/"}'

.PHONY: book book-pdf
book: book-pdf
	@$(OPEN) build/history-dog.pdf >/dev/null &

book-pdf: screenshots
	latexmk -lualatex -interaction=nonstopmode -halt-on-error -file-line-error \
		-outdir=build -jobname=history-dog master.tex
	@echo "Book: build/history-dog.pdf"

.PHONY: screenshots
screenshots: archive
	node book/screenshots.mjs
	@# Refresh reader dimensions if a comic was just typeset at a new size.
	@if test -n "$$(find site/comics -name '*.png' -newer site/stories.js -print)"; then python3 -B book/web.py; fi

.PHONY: archive
archive:
	python3 -B book/web.py
	python3 -B book/encyclopedia.py
	python3 -B book/edit_catalog.py

.PHONY: test
test: book-pdf test-orders
	python3 -B book/check.py
	node --check site/archive.js
	node --check site/wiki.js
	node --check site/edit.js
	node --check site/wiki-edit.js
	node --check site/wiki-read.js
	node --check site/family.js
	node --check site/stories.js
	node --test tests/edits.mjs tests/wiki.mjs tests/papers.mjs

.PHONY: web-book edition print
web-book:
	cp history-dog.pdf site/history-dog.pdf

# Preserve the press original under build/. Keep the reading copy under the
# Workers asset size limit, with its bookmarks and internal links intact.
edition: test
	python3 -B book/reading.py build/history-dog.pdf build/reading.pdf
	cp build/reading.pdf history-dog.pdf
	$(MAKE) lulu

.PHONY: lulu test-orders test-lulu configure-print
lulu:
	python3 -B book/lulu.py history-dog.pdf site/print
	node --test tests/print-assets.mjs

test-orders:
	node --check site/order.js
	node --test tests/orders.mjs
	python3 -B deploy/test_orders.py

test-lulu:
	python3 -B -m unittest discover -s tests -p test_lulu.py
	node --test tests/print-assets.mjs

PRINT_MODE ?= sandbox
configure-print:
	CLOUDFLARE_AUTH_PROFILE=history-dog python3 -I deploy/configure_print.py $(PRINT_MODE) $(WRANGLER)

print: book-pdf
	python3 -B book/letter.py build/history-dog.pdf build/history-dog-letter.pdf

.PHONY: connect
connect:
	bash connect.sh

include deploy/publisher.mk
include deploy/inbox.mk

.PHONY: configure-inbox
configure-inbox:
	python3 -I deploy/configure_inbox.py $(WRANGLER)
