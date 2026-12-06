from rest_framework import serializers


class IncrementInput(serializers.Serializer):
    amount = serializers.IntegerField(min_value=1, max_value=1000000)
    effectiveDate = serializers.DateField(input_formats=["%Y-%m-%d"])
    reason = serializers.CharField(max_length=200, allow_blank=False, trim_whitespace=True)

    def to_internal_value(self, data):
        if not isinstance(data, dict):
            raise serializers.ValidationError({"body": ["Send an object."]})
        unknown = set(data) - set(self.fields)
        if unknown:
            raise serializers.ValidationError(
                {key: ["This field is not allowed."] for key in unknown}
            )
        if isinstance(data.get("amount"), bool):
            raise serializers.ValidationError({"amount": ["Use a whole number."]})
        return super().to_internal_value(data)


class SalaryChangeInput(serializers.Serializer):
    amount = serializers.IntegerField(min_value=0, max_value=10_000_000)
    changeType = serializers.ChoiceField(choices=["initial", "edit", "increment", "decrement"])
    effectiveMonth = serializers.RegexField(r"^[0-9]{4}-(0[1-9]|1[0-2])$")
    reason = serializers.CharField(
        max_length=200, allow_blank=True, required=False, default="", trim_whitespace=True
    )

    def to_internal_value(self, data):
        if not isinstance(data, dict):
            raise serializers.ValidationError({"body": ["Send an object."]})
        unknown = set(data) - set(self.fields)
        if unknown:
            raise serializers.ValidationError(
                {key: ["This field is not allowed."] for key in unknown}
            )
        if isinstance(data.get("amount"), bool):
            raise serializers.ValidationError({"amount": ["Use a whole number."]})
        return super().to_internal_value(data)
