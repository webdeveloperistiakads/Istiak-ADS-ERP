"""Iris API: own conversations only, SSE answers, no data changes beyond chat history."""

import json

from django.core.exceptions import ValidationError
from django.http import StreamingHttpResponse
from django.utils import timezone
from rest_framework.exceptions import NotFound
from rest_framework.exceptions import ValidationError as DRFValidationError
from rest_framework.response import Response
from rest_framework.views import APIView

from assistant.models import Conversation, Message
from assistant.services import answer_words
from attendance.leave import iso_utc
from core.access import IsFullyAuthenticated
from core.tenancy import tenant_context

MAX_MESSAGE_CHARS = 2000
LIST_LIMIT = 50


def _event(payload: dict) -> str:
    return "data: " + json.dumps(payload, ensure_ascii=False) + "\n\n"


def own_conversation(request, conversation_id) -> Conversation:
    """A chat is private to its login, including for admins. Missing/foreign/invalid = 404."""
    try:
        return Conversation.objects.get(public_id=conversation_id, user=request.user)
    except (Conversation.DoesNotExist, ValidationError, ValueError) as exc:
        raise NotFound() from exc


def conversation_dto(conversation: Conversation) -> dict:
    last = conversation.messages.order_by("-created_at").first()
    return {
        "id": str(conversation.public_id),
        "title": conversation.title,
        "createdAt": iso_utc(conversation.created_at),
        "updatedAt": iso_utc(conversation.updated_at),
        "messageCount": conversation.messages.count(),
        "lastMessage": last.content[:160] if last else "",
    }


class ChatView(APIView):
    """POST a question; receive an event stream of answer words and a final done event."""

    permission_classes = [IsFullyAuthenticated]

    def post(self, request):
        message = request.data.get("message")
        if not isinstance(message, str) or not message.strip():
            raise DRFValidationError({"message": ["Write a message first."]})
        message = message.strip()
        if len(message) > MAX_MESSAGE_CHARS:
            raise DRFValidationError({"message": ["Use at most 2000 characters."]})

        conversation_id = request.data.get("conversationId")
        if conversation_id in (None, ""):
            conversation = Conversation.objects.create(user=request.user, title=message[:60])
        else:
            conversation = own_conversation(request, conversation_id)
        Message.objects.create(conversation=conversation, role=Message.Role.USER, content=message)
        user = request.user
        company_id = user.company_id

        def events():
            # Streaming content is consumed after middleware closes the tenant context.
            with tenant_context(company_id):
                chunks: list[str] = []
                for word in answer_words(user, conversation, message):
                    chunks.append(word)
                    yield _event({"delta": word})
                answer = "".join(chunks).strip()
                assistant_message = Message.objects.create(
                    conversation=conversation, role=Message.Role.ASSISTANT, content=answer
                )
                Conversation.objects.filter(pk=conversation.pk).update(updated_at=timezone.now())
                yield _event(
                    {
                        "done": True,
                        "conversationId": str(conversation.public_id),
                        "messageId": assistant_message.pk,
                        "text": answer,
                    }
                )

        response = StreamingHttpResponse(events(), content_type="text/event-stream")
        response["Cache-Control"] = "no-cache"
        response["X-Accel-Buffering"] = "no"
        return response


class ConversationListView(APIView):
    permission_classes = [IsFullyAuthenticated]

    def get(self, request):
        rows = Conversation.objects.filter(user=request.user).order_by("-updated_at")[:LIST_LIMIT]
        return Response([conversation_dto(row) for row in rows])


class ConversationDetailView(APIView):
    """Read or delete one of the signed-in user's own chats."""

    permission_classes = [IsFullyAuthenticated]

    def get(self, request, conversation_id):
        conversation = own_conversation(request, conversation_id)
        return Response(
            {
                **conversation_dto(conversation),
                "messages": [
                    {
                        "id": row.pk,
                        "role": row.role,
                        "content": row.content,
                        "createdAt": iso_utc(row.created_at),
                    }
                    for row in conversation.messages.order_by("created_at")
                ],
            }
        )

    def delete(self, request, conversation_id):
        conversation = own_conversation(request, conversation_id)
        conversation.delete()
        return Response(status=204)
