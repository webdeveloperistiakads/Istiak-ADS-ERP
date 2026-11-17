from rest_framework.response import Response
from rest_framework.views import APIView

from core.access import IsAdmin, IsEmployee
from dashboards.services import admin_dashboard, my_data


class AdminDashboardView(APIView):
    """dashboard.get: DashboardData (30 chart dates; the 7/30 toggle slices them client-side)."""

    permission_classes = [IsAdmin]

    def get(self, request):
        return Response(admin_dashboard())


class MeView(APIView):
    """me.get: MyData, the caller's own aggregate plus public projections only."""

    permission_classes = [IsEmployee]

    def get(self, request):
        return Response(my_data(request.user))
