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
