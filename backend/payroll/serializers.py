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
    changeType = serializers.ChoiceField(
        choices=["initial", "increment", "decrement", "correction"]
    )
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


class BulkSalaryInput(serializers.Serializer):
    effectiveMonth = serializers.RegexField(r"^[0-9]{4}-(0[1-9]|1[0-2])$")
    items = serializers.ListField(
        child=serializers.DictField(), min_length=1, max_length=200, allow_empty=False
    )

    def validate_items(self, items):
        clean = []
        for item in items:
            if set(item) != {"employeeId", "amount"}:
                raise serializers.ValidationError("Each item needs employeeId and amount.")
            amount = item["amount"]
            if (
                isinstance(amount, bool)
                or not isinstance(amount, int)
                or not 1 <= amount <= 10_000_000
            ):
                raise serializers.ValidationError("Use a whole amount above 0.")
            if not isinstance(item["employeeId"], str):
                raise serializers.ValidationError("employeeId must be text.")
            clean.append({"employeeId": item["employeeId"], "amount": amount})
        return clean
