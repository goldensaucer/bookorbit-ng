-- A magazine issue's series index is a date sort key (1991.0300), so every
-- place that names a book's position shows the issue's label instead.

package.loaded["document/documentregistry"] = {
    hasProvider = function()
        return true
    end,
}

package.loaded["util"] = {
    fixUtf8 = function(value)
        return value
    end,
}

package.loaded["ffi/util"] = {
    template = function(value)
        return value
    end,
}

package.loaded["gettext"] = function(text)
    return text
end

package.path = "koreader-plugin/bookorbit.koplugin/?.lua;" .. package.path

local CatalogUtil = require("bookorbit_catalog_util")

local function assertEqual(actual, expected, label)
    if actual ~= expected then
        error(string.format("%s: expected %s, got %s", label, tostring(expected), tostring(actual)))
    end
end

local issue = { seriesName = "Wired", seriesIndex = "1991.0300", issueLabel = "  March 1991 " }
assertEqual(CatalogUtil.issueLabel(issue), "March 1991", "the label is trimmed")
assertEqual(CatalogUtil.issueLabel({ seriesIndex = "3" }), nil, "a book has no label")
assertEqual(CatalogUtil.issueLabel({ issueLabel = "   " }), nil, "a blank label is no label")
assertEqual(CatalogUtil.issueLabel({ issueLabel = function() end }), nil, "a decoded JSON null is no label")
assertEqual(CatalogUtil.issueLabel(nil), nil, "no book, no label")

assertEqual(CatalogUtil.formatSeries(issue), "Wired · March 1991", "an issue's series line shows its label")
assertEqual(CatalogUtil.formatSeries({ seriesName = "Dune", seriesIndex = "2" }), "Dune #2", "a book keeps its number")
assertEqual(CatalogUtil.formatSeries({ seriesName = "Dune" }), "Dune", "no index, just the name")

assertEqual(CatalogUtil.issueYear(issue), "1991", "an issue groups under the year its label names")
assertEqual(CatalogUtil.issueYear({ issueLabel = "November-December 2026" }), "2026", "a double issue names one year")
assertEqual(CatalogUtil.issueYear({ issueLabel = "2024 Q2" }), "2024", "a quarter names its year first")
assertEqual(CatalogUtil.issueYear({ issueLabel = "#25" }), nil, "a bare number names no year")
assertEqual(CatalogUtil.issueYear({ seriesIndex = "1991.0300" }), nil, "a book without a label has no issue year")

print("bookorbit_catalog_issue_label_test.lua: ok")
