"""Iris chats. Every row belongs to one company and one login; nobody else can read it."""

import uuid

from django.conf import settings
from django.db import models
from django.utils import timezone

from core.models import TenantModel


class Conversation(TenantModel):
    public_id = models.UUIDField(default=uuid.uuid4, unique=True, editable=False)
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="iris_conversations"
    )
    title = models.CharField(max_length=80, default="New chat")

    pinned = models.BooleanField(default=False)
    pinned_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        db_table = "assistant_conversations"
        ordering = ["-pinned", "-pinned_at", "-updated_at", "-id"]

    def __str__(self) -> str:
        return self.title


class Message(TenantModel):
    class Role(models.TextChoices):
        USER = "user", "User"
        ASSISTANT = "assistant", "Assistant"

    conversation = models.ForeignKey(
        Conversation, on_delete=models.CASCADE, related_name="messages"
    )
    role = models.CharField(max_length=10, choices=Role.choices)
    content = models.TextField()

    class Meta:
        db_table = "assistant_messages"
        ordering = ["created_at"]

    def save(self, *args, **kwargs):
        adding = self._state.adding
        super().save(*args, **kwargs)
        if adding:
            Conversation.objects.filter(pk=self.conversation_id).update(updated_at=timezone.now())
