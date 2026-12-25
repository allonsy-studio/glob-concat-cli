import globConcat from "@allons-y/glob-concat";

export default () => globConcat(["src/*.css"], "dist/index.css");
