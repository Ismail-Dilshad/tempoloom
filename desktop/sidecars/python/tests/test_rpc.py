import io
import json

from tl_ai.rpc import INVALID_REQUEST, METHOD_NOT_FOUND, PARSE_ERROR, handle, serve


def test_answers_a_request_with_its_id():
    assert handle('{"jsonrpc":"2.0","id":7,"method":"ping"}') == {"jsonrpc": "2.0", "id": 7, "result": "pong"}


def test_lists_its_capabilities():
    reply = handle('{"jsonrpc":"2.0","id":1,"method":"capabilities"}')
    assert "ping" in reply["result"]["methods"]


def test_reports_errors_with_json_rpc_codes():
    assert handle("not json")["error"]["code"] == PARSE_ERROR
    assert handle('{"id":1,"method":"ping"}')["error"]["code"] == INVALID_REQUEST
    assert handle('{"jsonrpc":"2.0","id":2,"method":"nope"}')["error"]["code"] == METHOD_NOT_FOUND


def test_notifications_get_no_reply_and_the_loop_keeps_going():
    out = io.StringIO()
    serve(io.StringIO('{"jsonrpc":"2.0","method":"ping"}\n\n{"jsonrpc":"2.0","id":3,"method":"ping"}\n'), out)
    replies = [json.loads(line) for line in out.getvalue().splitlines()]
    assert replies == [{"jsonrpc": "2.0", "id": 3, "result": "pong"}]
