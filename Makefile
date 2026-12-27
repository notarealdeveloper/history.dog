WRANGLER ?= npx --yes wrangler@4.176.0
PORT ?= 8080
OPEN ?= $(if $(filter Darwin,$(shell uname -s)),open,xdg-open)

.PHONY: preview deploy check wiki-preview wiki-export pull-edits
preview: screenshots web-book
	python3 -m http.server $(PORT) --bind 127.0.0.1 --directory site

wiki-preview: archive web-book
	$(WRANGLER) dev --local --infer-origin-from-routes=false --ip 127.0.0.1 --port $(PORT)

pull-edits:
	python3 -I deploy/pull_edits.py --photos

wiki-export:
	python3 -I deploy/export_wiki.py

deploy: archive web-book
	$(WRANGLER) deploy

check: archive web-book
	@set -e; cd site; for file in index.html order.html *.json *.pdf *.js *.css *.svg plates/* fonts/* comics/*.png comics/*.html wiki/*.html; do \
		path=$$file; if [ "$$file" = index.html ]; then path=; fi; \
		curl --location --fail --silent --show-error --retry 2 "https://history.dog/$$path" | cmp - "$$file"; \
		echo "Verified $$file"; \
	done
	@curl --fail --silent --show-error --retry 2 https://history.dog/api/wiki | \
		python3 -c 'import json,sys; seed=list(json.load(open("book/family.json"))); assert list(json.load(sys.stdin)["family"])[:len(seed)] == seed'
	@echo "Verified live encyclopedia article order"
	@curl --fail --silent --show-error --retry 2 https://history.dog/api/wiki/papers/story/call/history | \
		python3 -c 'import json,sys; h=json.load(sys.stdin); assert h["version"] == h["items"][0]["version"] >= 1'
	@echo "Verified live family papers history"
	@curl --fail --silent --show-error --retry 2 https://history.dog/api/order/catalog | \
		python3 -c 'import json,sys; remote=json.load(sys.stdin); assert all(remote[k]==v for k,v in json.load(open("build/approved.json")).items())'
	@echo "Verified printable subjects, covers and frozen revision"

.PHONY: db
db:
	@printf '%s\n' '{"version":1,"kind":"website","title":"From The Hancock Mahan Clegg Myles Wilkes Tillotson Family Archive","path":"site/index.html","url":"https://history.dog/"}'

.PHONY: book book-pdf
ifeq ($(strip $(CONFIG)),)
book: book-pdf
	@$(OPEN) build/history-dog.pdf >/dev/null &
else
book: preview-book
	@$(OPEN) "$(OUTPUT)/reading.pdf" >/dev/null &
endif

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
	python3 -B orders/catalog.py

.PHONY: test
test: book-pdf $(PDF_PYTHON)
	$(PDF_PYTHON) -B tests/custom.py
	python3 -B book/check.py
	node --check site/archive.js
	node --check site/comic.js
	node --check site/wiki.js
	node --check site/edit.js
	node --check site/wiki-edit.js
	node --check site/wiki-read.js
	node --check site/identify.js
	node --check site/name-field.js
	node --check site/spots.js
	node --check site/family.js
	node --check site/stories.js
	node tests/biographies.mjs
	$(MAKE) test-worker

PDF_PYTHON ?= build/pdf-env/bin/python3
build/pdf-env/bin/python3: build/pdf-env/.ready
build/pdf-env/.ready:
	@if command -v uv >/dev/null; then \
		uv venv --allow-existing --python "$$(command -v python3)" build/pdf-env && \
		uv pip install --python build/pdf-env/bin/python3 PyMuPDF==1.26.7; \
	else python3 -m venv build/pdf-env && build/pdf-env/bin/python3 -m pip install PyMuPDF==1.26.7; fi
	touch $@

.PHONY: web-book edition print
web-book:
	cp history-dog.pdf site/history-dog.pdf

# Preserve the press original under build/. Keep the reading copy under the
# Workers asset size limit, with its bookmarks and internal links intact.
edition: test $(PDF_PYTHON)
	$(PDF_PYTHON) -B book/reading.py build/history-dog.pdf build/reading.pdf
	cp build/reading.pdf history-dog.pdf

print: book-pdf $(PDF_PYTHON)
	$(PDF_PYTHON) -B book/letter.py build/history-dog.pdf build/history-dog-letter.pdf

.PHONY: connect
connect:
	bash connect.sh

include deploy/publisher.mk
include deploy/inbox.mk

.PHONY: configure-inbox
configure-inbox:
	python3 -I deploy/configure_inbox.py $(WRANGLER)

.PHONY: order-sandbox order-live order-provision stripe-test
stripe-test:
	@python3 -I orders/setup.py stripe-test $(WRANGLER)

order-sandbox:
	@python3 -I orders/setup.py sandbox $(WRANGLER)

order-live:
	@python3 -I orders/setup.py live $(WRANGLER)

order-provision:
	@python3 -I orders/setup.py provision $(WRANGLER)

OUTPUT ?= build/custom
export CONFIG OUTPUT SLUG REVISION
.PHONY: preview-book validate-book lulu print-review approve-article
lulu: CONFIG = examples/default.json
preview-book validate-book lulu: book-pdf $(PDF_PYTHON)
	@test -n "$$CONFIG" || { echo "Pass CONFIG=examples/luna.json"; exit 1; }
	$(PDF_PYTHON) -B book/custom.py $(patsubst %-book,%,$@) --prepared --config "$$CONFIG" --output "$$OUTPUT"

print-review: wiki-export
	python3 -B orders/catalog.py review

approve-article:
	python3 -B orders/catalog.py approve "$$SLUG" "$$REVISION"


.PHONY: orders test-worker test-orders
orders:
	@python3 -I orders/admin.py

test-worker: archive
	python3 -B tests/test_catalog.py
	node --test tests/orientation.mjs tests/edits.mjs tests/captions.mjs tests/wiki.mjs tests/papers.mjs tests/order-plan.mjs tests/orders.mjs tests/commerce.mjs

# Keep the earlier public target names, pointed at the configurable press.
.PHONY: test-lulu configure-print
test-lulu: book-pdf $(PDF_PYTHON)
	$(PDF_PYTHON) -B tests/custom.py --render

configure-print: order-sandbox

test-orders: book-pdf $(PDF_PYTHON) test-worker
	$(PDF_PYTHON) -B tests/custom.py
	node tests/order-browser.mjs

.PHONY: sample-proof cloud-preview cloud-config cloud-deploy
sample-proof: archive
	@test -n "$$CONFIG" || { echo "Pass CONFIG=examples/luna.json"; exit 1; }
	docker build -t history-dog-printer:proof .
	python3 -B orders/sample.py "$$CONFIG"

cloud-config: archive web-book
	npm install --no-save --package-lock=false --ignore-scripts --no-audit --no-fund @cloudflare/containers@0.3.7
	python3 -B orders/cloud.py


cloud-deploy: cloud-config
	$(WRANGLER) deploy --config wrangler.cloud.jsonc

cloud-preview: cloud-config
	$(WRANGLER) dev --local --config wrangler.cloud.jsonc --ip 127.0.0.1 --port $(PORT) --infer-origin-from-routes=false
