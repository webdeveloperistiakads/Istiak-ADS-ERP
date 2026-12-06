"""Content negotiation for the Istiak AI answer stream."""

from rest_framework.renderers import BaseRenderer


class EventStreamRenderer(BaseRenderer):
    """Lets DRF accept `Accept: text/event-stream` (what the browser sends for Istiak AI chat).

    The answer itself is a StreamingHttpResponse and never passes through a renderer.
    ChatView renders every DRF Response (errors before the stream starts) as JSON, so this
    renderer only exists to make content negotiation succeed.
    """

    media_type = "text/event-stream"
    format = "sse"
    charset = "utf-8"

    def render(self, data, accepted_media_type=None, renderer_context=None):
        raise NotImplementedError("Istiak AI answers are streamed; errors are rendered as JSON.")
