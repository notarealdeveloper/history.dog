WRANGLER ?= npx --yes wrangler@4.176.0
PORT ?= 8080
OPEN ?= $(if $(filter Darwin,$(shell uname -s)),open,xdg-open)

.PHONY: preview deploy check
preview: screenshots
	python3 -m http.server $(PORT) --bind 127.0.0.1 --directory site

deploy: screenshots
	$(WRANGLER) deploy

check: archive
	@set -e; cd site; for file in index.html *.js *.css *.svg plates/* fonts/* comics/*.png wiki/*.html; do \
		path=$$file; if [ "$$file" = index.html ]; then path=; fi; \
		curl --location --fail --silent --show-error --retry 2 "https://history.dog/$$path" | cmp - "$$file"; \
		echo "Verified $$file"; \
	done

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

.PHONY: test
test: book-pdf
	python3 -B book/check.py
	node --check site/archive.js
	node --check site/wiki.js
	node --check site/family.js
	node --check site/stories.js
