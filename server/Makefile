.PHONY: install seed run test lint docker

install:
	pip install -e ".[dev]"

seed:
	python -m app.seed

run:
	uvicorn app.main:app --reload --port 8000

test:
	pytest -q

lint:
	ruff check app tests

docker:
	docker compose up --build
