from rest_framework.exceptions import ValidationError
from rest_framework.response import Response
from rest_framework.views import APIView

from ai import productivity, providers
from core.access import IsAdmin, IsEmployee, IsFullyAuthenticated, get_scoped_or_404
from people.models import Employee


def period_query(request):
    period = request.query_params.get("period", "monthly")
    if period not in ("weekly", "monthly", "all"):
        raise ValidationError({"period": ["Must be weekly, monthly or all."]})
    return period


class MyProductivityView(APIView):
    permission_classes = [IsEmployee]

    def get(self, request):
        period = period_query(request)
        employee = get_scoped_or_404(Employee, user=request.user)
        return Response(productivity.details(employee, period))


class ProductivityDetailsView(APIView):
    permission_classes = [IsAdmin]

    def get(self, request, employee_id):
        employee = get_scoped_or_404(Employee, employee_code=employee_id)
        return Response(productivity.details(employee, period_query(request)))


class ProductivityLeaderboardView(APIView):
    permission_classes = [IsFullyAuthenticated]

    def get(self, request):
        return Response(productivity.leaderboard(period_query(request)))


class AIHealthView(APIView):
    """Admin only: is the main model up, is the backup up, and which one answers now."""

    permission_classes = [IsAdmin]

    def get(self, request):
        return Response(providers.health())
