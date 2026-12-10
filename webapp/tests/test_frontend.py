from fastapi.testclient import TestClient

from frontend.app import create_app


def test_serves_page_and_assets():
    with TestClient(create_app()) as client:
        page = client.get("/")
        assert page.status_code == 200
        assert "/static/js/app.js" in page.text

        js = client.get("/static/js/app.js")
        assert js.status_code == 200
        assert "javascript" in js.headers["content-type"]

        assert client.get("/static/css/style.css").status_code == 200


def test_config_js_carries_backend_url():
    with TestClient(create_app(backend_url="http://data.example:9000")) as client:
        res = client.get("/config.js")
        assert res.status_code == 200
        assert '"backendUrl": "http://data.example:9000"' in res.text
