from rest_framework import serializers


class StrictSerializer(serializers.Serializer):
    def to_internal_value(self, data):
        if not isinstance(data, dict):
            raise serializers.ValidationError({"body": ["Send an object."]})
        unknown = set(data) - set(self.fields)
        if unknown:
            raise serializers.ValidationError(
                {key: ["This field is not allowed."] for key in unknown}
            )
        return super().to_internal_value(data)


class ReportItemInput(StrictSerializer):
    id = serializers.CharField(max_length=120, allow_blank=True)
    text = serializers.CharField(max_length=500, allow_blank=True, trim_whitespace=True)
    taskId = serializers.CharField(max_length=200, required=False)
    dueDate = serializers.DateField(required=False, input_formats=["%Y-%m-%d"])


class DailyDraftInput(StrictSerializer):
    date = serializers.DateField(input_formats=["%Y-%m-%d"])
    done = ReportItemInput(many=True, max_length=50)
    upcoming = ReportItemInput(many=True, max_length=50)
    dayNote = serializers.CharField(max_length=1000, allow_blank=True, trim_whitespace=True)


class ReportQuery(serializers.Serializer):
    kind = serializers.ChoiceField(choices=["daily", "weekly", "monthly"], required=False)
    from_date = serializers.DateField(required=False, input_formats=["%Y-%m-%d"])
    to = serializers.DateField(required=False, input_formats=["%Y-%m-%d"])
    employeeId = serializers.CharField(required=False)
    departmentId = serializers.CharField(required=False)
    page = serializers.IntegerField(min_value=1, default=1)

    def validate(self, data):
        if data.get("from_date") and data.get("to") and data["to"] < data["from_date"]:
            raise serializers.ValidationError({"to": ["End must be on or after start."]})
        return data


class GeneratePeriodInput(StrictSerializer):
    kind = serializers.ChoiceField(choices=["weekly", "monthly"])
    # "from" is a keyword; the field is declared below under its wire name.
    regenerate = serializers.BooleanField(required=False, default=False)


GeneratePeriodInput._declared_fields["from"] = serializers.DateField(input_formats=["%Y-%m-%d"])


class PeriodSectionInput(StrictSerializer):
    id = serializers.ChoiceField(
        choices=["totals", "done", "upcoming", "meetings", "time", "highlights", "risks"]
    )
    heading = serializers.CharField(max_length=100, trim_whitespace=True)
    lines = serializers.ListField(
        child=serializers.CharField(max_length=2000, allow_blank=True, trim_whitespace=False),
        max_length=200,
    )


class PeriodDraftInput(StrictSerializer):
    editedSummary = PeriodSectionInput(many=True, min_length=7, max_length=7)
    reviewed = serializers.BooleanField()
    acknowledgedIncomplete = serializers.BooleanField()

    def validate_editedSummary(self, value):
        if len({section["id"] for section in value}) != 7:
            raise serializers.ValidationError("Send each of the seven sections once.")
        return value
