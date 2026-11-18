from rest_framework.response import Response
from rest_framework.views import APIView

from core.access import IsAdmin, IsEmployee
from dashboards.services import admin_dashboard, admin_data, my_data, shell_status, work_data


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


class AdminDataView(APIView):
    """admin.get: AdminData aggregate; the Stellar secret is masked."""

    permission_classes = [IsAdmin]

    def get(self, request):
        return Response(admin_data())


class WorkDataView(APIView):
    """work.get: WorkData aggregate."""

    permission_classes = [IsAdmin]

    def get(self, request):
        return Response(work_data())


class ShellStatusView(APIView):
    """shell.status: admin shell health/pending counts (supplemental contract route)."""

    permission_classes = [IsAdmin]

    def get(self, request):
        return Response(shell_status())
